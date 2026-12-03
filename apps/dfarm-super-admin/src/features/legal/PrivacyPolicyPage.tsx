import React from 'react'
import { Link } from 'react-router-dom'
import { ClayCard } from '@/components/ui/ClayCard'
import { ShieldCheck, ArrowLeft } from 'lucide-react'

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8F4F0] px-4 py-10 text-[#211B18]">
      <div className="mx-auto max-w-3xl space-y-6">
        <ClayCard className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#F1E7E0] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#FF6A00]" />
              <div>
                <h1 className="text-2xl font-black text-[#211B18]">Privacy Policy</h1>
                <p className="text-xs text-[#817A75]">DFarm Central Federation • Effective December 2026</p>
              </div>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF6A00] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Console Login</span>
            </Link>
          </div>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">1. Information We Collect</h2>
            <p>
              DFarm processes operational data needed to provision dairy tenant organizations and manage platform
              operations, including business profiles, administrator contact details, and tenant operational telemetry.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">2. Transactional Email &amp; Google API Usage</h2>
            <p>
              Administrator email addresses and mobile numbers are used strictly for authentication, OTP verification,
              and single-use Primary Dairy Admin activation invitations. When configured with the Gmail API (
              <code>gmail.send</code>), DFarm sends outbound platform invitations only and never reads or sells
              personal inbox contents.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">3. Security &amp; Contact</h2>
            <p>
              Each dairy tenant uses isolated database storage, sensitive keys are encrypted at rest with AES-256-GCM,
              and invitation tokens are stored as SHA-256 hashes. Contact:{' '}
              <a href="mailto:d.farm.expart@gmail.com" className="font-semibold text-[#FF6A00] underline">
                d.farm.expart@gmail.com
              </a>
              .
            </p>
          </section>
        </ClayCard>
      </div>
    </div>
  )
}
