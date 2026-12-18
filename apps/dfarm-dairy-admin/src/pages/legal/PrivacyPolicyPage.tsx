import React from 'react'
import { Link } from 'react-router-dom'
import { ClayCard } from '@/components/ui/ClayCard'
import { ShieldCheck, ArrowLeft } from 'lucide-react'

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#FFF5EE] px-4 py-10 text-[#211B18]">
      <div className="mx-auto max-w-3xl space-y-6">
        <ClayCard className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#F1E7E0] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#FF6A00]" />
              <div>
                <h1 className="text-2xl font-black text-[#211B18]">Privacy Policy</h1>
                <p className="text-xs text-[#817A75]">DFarm Smart Dairy Management Platform • Effective December 2026</p>
              </div>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF6A00] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Portal Login</span>
            </Link>
          </div>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">1. Information We Collect</h2>
            <p>
              DFarm processes operational and onboarding data needed to run dairy collection centers, Farmer App
              accounts, and tenant portals, including business details, user and farmer profile details, mobile numbers,
              email addresses, bank beneficiary payout details, optional consent-based facial recognition templates
              (YuNet/SFace embeddings), optional center-discovery location coordinates, and procurement/ledger entries.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">2. Transactional Email &amp; Google API Usage</h2>
            <p>
              Contact details are used strictly for account authentication, one-time passcodes (OTPs), and single-use
              Dairy Admin activation emails. When configured with the Gmail API (<code>gmail.send</code>), DFarm uses
              it solely to send outbound system emails and never reads or shares personal inbox messages.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">3. Security, Deletion &amp; Contact</h2>
            <p>
              Tenants use isolated databases with Row-Level Security, sensitive banking and biometric payloads are
              encrypted at rest with AES-256-GCM (or SQLCipher on mobile offline caches), and activation tokens are
              stored as SHA-256 hashes. To request account or biometric deletion or privacy support (see public{' '}
              <Link to="/account-deletion" className="font-semibold text-[#FF6A00] underline">
                /account-deletion
              </Link>{' '}
              policy), email{' '}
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
