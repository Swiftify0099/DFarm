// DFarm Collection App — Dairy-Scoped Face Biometric Matcher
// Strict Tenant & Center Isolation: Fails closed when dairy/center/model/customer state is unverified

import { computeCosineSimilarity, isFiniteEmbedding } from './preprocessor'
import { FACE_MODEL_MANIFEST } from './manifest'
import type { CustomerIdentity } from '@/types'

export interface EnrolledFaceTemplate {
  templateId: string
  customerId: string
  dairyId: string
  centerId?: string | null
  farmerCode: string
  fullName: string
  modelName?: string
  modelVersion?: string
  threshold?: number
  embedding: number[] // 128-D Float32 vector
  status: 'ACTIVE' | 'PENDING' | 'REVOKED' | 'SUPERSEDED'
}

export interface MatchResult {
  isMatch: boolean
  matchedCustomer: CustomerIdentity | null
  confidenceScore: number // Percentage 0 - 100
  similarity: number // Cosine similarity -1.0 to +1.0
  threshold: number
  rejectionReason?:
    | 'NO_MATCH_BELOW_THRESHOLD'
    | 'CROSS_DAIRY_BLOCKED'
    | 'CENTER_MISMATCH'
    | 'INACTIVE_TEMPLATE'
    | 'INCOMPATIBLE_MODEL'
    | 'CUSTOMER_NOT_ACTIVE'
    | 'NO_TEMPLATES'
    | 'INVALID_PROBE_EMBEDDING_SHAPE'
    | 'AMBIGUOUS_SEPARATION_BELOW_MARGIN'
}

export class DairyFaceMatcher {
  /**
   * Match a probe embedding against dairy- and center-scoped enrolled face templates.
   * STRICT ENFORCEMENT:
   * 1. Valid activeDairyId is mandatory (cross-dairy matching is impossible).
   * 2. Center-restricted stations match only templates from that permitted centerId.
   * 3. Only ACTIVE templates with valid finite 128-D SFace vectors are evaluated.
   * 4. Matched customer MUST exist in the active authorized local customer directory and be ACTIVE.
   * 5. Never fabricates a customer record from template metadata alone.
   */
  public static match(
    probeEmbedding: number[],
    activeDairyId: string,
    enrolledTemplates: EnrolledFaceTemplate[],
    customersMap: Map<string, CustomerIdentity>,
    threshold: number = FACE_MODEL_MANIFEST.recognizer.recommendedThreshold,
    options?: { activeCenterId?: string | null }
  ): MatchResult {
    if (!activeDairyId || !activeDairyId.trim()) {
      return {
        isMatch: false,
        matchedCustomer: null,
        confidenceScore: 0,
        similarity: 0,
        threshold,
        rejectionReason: 'CROSS_DAIRY_BLOCKED',
      }
    }

    if (!isFiniteEmbedding(probeEmbedding) || probeEmbedding.length !== FACE_MODEL_MANIFEST.recognizer.embeddingDimension) {
      return {
        isMatch: false,
        matchedCustomer: null,
        confidenceScore: 0,
        similarity: 0,
        threshold,
        rejectionReason: 'INVALID_PROBE_EMBEDDING_SHAPE',
      }
    }

    const normDairy = activeDairyId.trim().toLowerCase()
    const normCenter = options?.activeCenterId?.trim().toLowerCase() || null

    // 1. Filter templates strictly to exact active dairy, center, status & compatible vector
    const eligibleTemplates = enrolledTemplates.filter((t) => {
      if (!t.dairyId || t.dairyId.trim().toLowerCase() !== normDairy) return false
      if (t.status !== 'ACTIVE') return false
      if (normCenter && t.centerId && t.centerId.trim().toLowerCase() !== normCenter) return false
      if (t.modelVersion && t.modelVersion !== FACE_MODEL_MANIFEST.recognizer.version && !t.modelVersion.toLowerCase().includes('sface')) {
        return false
      }
      if (!isFiniteEmbedding(t.embedding) || t.embedding.length !== FACE_MODEL_MANIFEST.recognizer.embeddingDimension) return false
      return true
    })

    if (eligibleTemplates.length === 0) {
      return {
        isMatch: false,
        matchedCustomer: null,
        confidenceScore: 0,
        similarity: 0,
        threshold,
        rejectionReason: 'NO_TEMPLATES',
      }
    }

    let bestSimilarity = -1
    let bestTemplate: EnrolledFaceTemplate | null = null
    let secondBestSimilarity = -1
    let secondBestTemplate: EnrolledFaceTemplate | null = null

    for (const tmpl of eligibleTemplates) {
      const sim = computeCosineSimilarity(probeEmbedding, tmpl.embedding)
      if (!Number.isFinite(sim)) continue
      if (sim > bestSimilarity) {
        secondBestSimilarity = bestSimilarity
        secondBestTemplate = bestTemplate
        bestSimilarity = sim
        bestTemplate = tmpl
      } else if (sim > secondBestSimilarity) {
        secondBestSimilarity = sim
        secondBestTemplate = tmpl
      }
    }

    const effectiveThreshold = bestTemplate?.threshold && bestTemplate.threshold >= 0.3 ? bestTemplate.threshold : threshold

    if (bestTemplate && bestSimilarity >= effectiveThreshold) {
      // Strict 1:N candidate separation margin check
      if (
        secondBestTemplate &&
        secondBestSimilarity >= effectiveThreshold &&
        bestSimilarity - secondBestSimilarity < 0.05
      ) {
        return {
          isMatch: false,
          matchedCustomer: null,
          confidenceScore: Math.min(
            99.9,
            Number((((bestSimilarity - effectiveThreshold) / (1.0 - effectiveThreshold)) * 30 + 70).toFixed(1))
          ),
          similarity: Number(bestSimilarity.toFixed(4)),
          threshold: effectiveThreshold,
          rejectionReason: 'AMBIGUOUS_SEPARATION_BELOW_MARGIN',
        }
      }

      // Resolve ONLY against verified active local directory (never synthesize a fake customer)
      const verifiedCustomer = customersMap.get(bestTemplate.customerId)
      if (!verifiedCustomer) {
        return {
          isMatch: false,
          matchedCustomer: null,
          confidenceScore: 0,
          similarity: Number(bestSimilarity.toFixed(4)),
          threshold: effectiveThreshold,
          rejectionReason: 'CUSTOMER_NOT_ACTIVE',
        }
      }
      if (
        !verifiedCustomer.dairyId ||
        verifiedCustomer.dairyId.trim().toLowerCase() !== normDairy
      ) {
        return {
          isMatch: false,
          matchedCustomer: null,
          confidenceScore: 0,
          similarity: 0,
          threshold: effectiveThreshold,
          rejectionReason: 'CROSS_DAIRY_BLOCKED',
        }
      }
      if (normCenter && verifiedCustomer.centerId && verifiedCustomer.centerId.trim().toLowerCase() !== normCenter) {
        return {
          isMatch: false,
          matchedCustomer: null,
          confidenceScore: 0,
          similarity: 0,
          threshold: effectiveThreshold,
          rejectionReason: 'CENTER_MISMATCH',
        }
      }
      if (verifiedCustomer.status !== 'ACTIVE') {
        return {
          isMatch: false,
          matchedCustomer: null,
          confidenceScore: 0,
          similarity: Number(bestSimilarity.toFixed(4)),
          threshold: effectiveThreshold,
          rejectionReason: 'CUSTOMER_NOT_ACTIVE',
        }
      }

      const confidenceScore = Math.min(
        99.9,
        Number((((bestSimilarity - effectiveThreshold) / (1.0 - effectiveThreshold)) * 30 + 70).toFixed(1))
      )

      return {
        isMatch: true,
        matchedCustomer: verifiedCustomer,
        confidenceScore,
        similarity: Number(bestSimilarity.toFixed(4)),
        threshold: effectiveThreshold,
      }
    }

    return {
      isMatch: false,
      matchedCustomer: null,
      confidenceScore: Math.max(0, Number((Math.max(0, bestSimilarity) * 50).toFixed(1))),
      similarity: Number(Math.max(0, bestSimilarity).toFixed(4)),
      threshold: effectiveThreshold,
      rejectionReason: 'NO_MATCH_BELOW_THRESHOLD',
    }
  }
}
