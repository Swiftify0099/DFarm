import React from 'react'
import { Link } from 'react-router-dom'
import { ClayCard } from '@/components/ui/ClayCard'
import { ShieldCheck, ArrowLeft } from 'lucide-react'

export const AccountDeletionPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#FFF5EE] px-4 py-10 text-[#211B18]">
      <div className="mx-auto max-w-3xl space-y-6">
        <ClayCard className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#F1E7E0] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#FF6A00]" />
              <div>
                <h1 className="text-2xl font-black text-[#211B18]">Account &amp; Data Deletion</h1>
                <p className="text-xs text-[#817A75]">DFarm Smart Dairy Management Platform • Effective December 2026</p>
              </div>
            </div>
            <Link
              to="/privacy"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF6A00] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Privacy Policy</span>
            </Link>
          </div>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">1. Request Deletion Inside the DDFarm App</h2>
            <p>
              Approved farmers (<strong>Profile</strong> tab) and dairy staff (<strong>More</strong> tab) can tap{' '}
              <strong>Request Account &amp; Biometric Deletion</strong> to submit a prefilled{' '}
              <code>ACCOUNT_ACCESS</code> request routed directly to your dairy&apos;s authorized helpdesk queue tied
              to your verified tenant and identity.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">2. Request Deletion Without Signing In</h2>
            <p>
              If your registration is pending approval, your device was revoked, or you uninstalled DDFarm, email{' '}
              <a href="mailto:d.farm.expart@gmail.com" className="font-semibold text-[#FF6A00] underline">
                d.farm.expart@gmail.com
              </a>{' '}
              referencing your registered mobile number, dairy center name, and Farmer/Staff ID with subject{' '}
              <code>Account Deletion Request</code>.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#544E49]">
            <h2 className="text-base font-bold text-[#211B18]">3. Data Deleted vs. Statutorily Retained Records</h2>
            <p>
              App login access, registered personal mobile devices, active sessions, optional facial recognition
              templates, and local cached drafts are revoked and purged upon identity verification. Historical milk
              collection entries, settled payouts, advance/bonus postings, and audit logs are retained solely where
              required by cooperative accounting and tax law. Google Play requires completion within a reasonably quick
              period; once verified, DDFarm targets an internal operational SLA of up to 30 calendar days.
            </p>
          </section>
        </ClayCard>
      </div>
    </div>
  )
}
