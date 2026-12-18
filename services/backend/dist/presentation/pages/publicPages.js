const SHARED_PAGE_STYLES = `
  body {
    margin: 0;
    padding: 32px 16px;
    background: #F8F4F0;
    color: #211B18;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    line-height: 1.6;
  }
  .container {
    max-width: 760px;
    margin: 0 auto;
    background: #FFFFFF;
    border-radius: 24px;
    padding: 36px 32px;
    border: 1px solid #F1E7E0;
    box-shadow: 0 12px 30px rgba(33, 27, 24, 0.06);
  }
  .badge {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 999px;
    background: #FFF0E5;
    color: #C2410C;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }
  h1 {
    margin: 14px 0 8px 0;
    font-size: 28px;
    line-height: 1.25;
  }
  h2 {
    margin: 26px 0 8px 0;
    font-size: 18px;
    color: #211B18;
  }
  p, li {
    color: #544E49;
    font-size: 15px;
  }
  ul {
    padding-left: 20px;
  }
  a {
    color: #EA580C;
    font-weight: 600;
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
  .footer {
    margin-top: 32px;
    padding-top: 16px;
    border-top: 1px solid #F1E7E0;
    font-size: 13px;
    color: #817A75;
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
  }
`;
export function renderPublicHomeHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DFarm Platform — Smart Dairy Management System</title>
  <style>${SHARED_PAGE_STYLES}</style>
</head>
<body>
  <main class="container">
    <span class="badge">DFarm Smart Dairy Platform</span>
    <h1>DFarm Platform Services</h1>
    <p>
      DFarm is a multi-tenant smart dairy management platform supporting milk collection centers,
      farmer ledger accounting, payout reconciliation, and dairy administrator onboarding.
    </p>
    <h2>Platform Links</h2>
    <ul>
      <li><a href="/privacy">Privacy Policy</a></li>
      <li><a href="/health/live">API Service Health Status</a></li>
    </ul>
    <div class="footer">
      <span>Contact: <a href="mailto:d.farm.expart@gmail.com">d.farm.expart@gmail.com</a></span>
      <a href="/privacy">Privacy Policy</a>
    </div>
  </main>
</body>
</html>`;
}
export function renderPrivacyPolicyHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Privacy Policy — DFarm Platform</title>
  <style>${SHARED_PAGE_STYLES}</style>
</head>
<body>
  <main class="container">
    <span class="badge">Legal &amp; Data Protection</span>
    <h1>Privacy Policy</h1>
    <p><strong>Effective Date:</strong> December 2026 &bull; <strong>Platform:</strong> DFarm Smart Dairy Management System</p>

    <h2>1. Information We Collect</h2>
    <p>
      DFarm Platform processes operational and onboarding data needed for dairy collection centers, Farmer App accounts,
      and Dairy Admin portals, including:
    </p>
    <ul>
      <li><strong>Account &amp; Profile Details:</strong> Dairy business details, administrator and farmer names, village/center affiliations, registered mobile numbers, milk category preferences, and email addresses.</li>
      <li><strong>Financial &amp; Payout Details:</strong> Milk procurement quantities/quality records, advance/bonus ledgers, settlement bills, and farmer bank beneficiary details (account holder name, account number, IFSC, bank name).</li>
      <li><strong>Optional Device Permissions &amp; Biometrics:</strong> Camera access and optional facial recognition templates (YuNet/SFace embeddings) captured only with explicit consent; approximate/precise location for nearby dairy discovery when enabled; and personal device installation identifiers for session/revocation security.</li>
    </ul>

    <h2>2. How We Use Information &amp; Google API Services</h2>
    <p>
      We use authorized contact and operational details strictly to authenticate users, dispatch one-time passcodes (OTPs),
      process milk collections and settlements, prevent fraud/duplicate sessions, and deliver transactional activation invitations and operational notices.
    </p>
    <ul>
      <li>
        When configured with the Gmail API (<code>https://www.googleapis.com/auth/gmail.send</code> scope),
        DFarm uses that permission exclusively to send outbound transactional activation and platform notification emails.
      </li>
      <li>DFarm does not read, scan, index, sell, or share personal inbox emails or user data with third-party advertisers.</li>
      <li>
        DFarm Platform&apos;s use and transfer of information received from Google APIs adheres to the
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
          Google API Services User Data Policy
        </a>, including the Limited Use requirements.
      </li>
    </ul>

    <h2>3. Data Security, Offline Storage &amp; Tenant Isolation</h2>
    <p>
      Each dairy tenant operates with isolated PostgreSQL database boundaries and Row-Level Security (RLS). Sensitive credentials,
      beneficiary bank account numbers, and biometric template payloads are encrypted at rest using AES-256-GCM, and activation tokens
      are stored as cryptographic SHA-256 hashes. On Android, offline cache drafts use SQLCipher with keys guarded by Android Keystore;
      on web browsers, WebCrypto AES-GCM encrypts stored records on disk (with non-sensitive allowlists and standard browser XSS origin boundaries).
    </p>

    <h2>4. Data Retention &amp; Contact</h2>
    <p>
      Records are retained only as required for active tenant accounts, milk settlement operations, and cooperative/statutory audit compliance.
      To request data corrections, account deletion, biometric template purge, or privacy support, review our
      <a href="/account-deletion">Account &amp; Data Deletion instructions</a> or contact
      <a href="mailto:d.farm.expart@gmail.com">d.farm.expart@gmail.com</a>.
    </p>

    <div class="footer">
      <a href="/">&larr; Back to DFarm Platform</a>
      <span>&copy; 2026 DFarm Platform</span>
    </div>
  </main>
</body>
</html>`;
}
export function renderAccountDeletionHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DFarm &mdash; Account &amp; Data Deletion</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; max-width: 720px; margin: 40px auto; padding: 0 20px; color: #1f2937; background: #fafaf9; }
    main { background: #ffffff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 28px; }
    h1 { color: #064e3b; margin-top: 0; }
    h2 { color: #065f46; font-size: 1.1rem; margin-top: 1.5rem; }
    a { color: #047857; }
    .footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #e7e5e4; display: flex; justify-content: space-between; font-size: 0.9rem; color: #57534e; }
  </style>
</head>
<body>
  <main>
    <h1>DFarm Account &amp; Data Deletion Request</h1>
    <p>DFarm allows registered farmers and operators to request deletion of their app account and associated personal profile or face-recognition templates.</p>

    <h2>1. Request Deletion Inside the DDFarm App</h2>
    <p>Approved users can sign in to the DDFarm app, open the <strong>Profile</strong> screen, and tap <strong>Request Account &amp; Biometric Deletion</strong>. This opens a prefilled <code>ACCOUNT_ACCESS</code> request routed directly to your dairy&apos;s authorized helpdesk queue tied to your verified tenant and customer/user identity.</p>

    <h2>2. Request Deletion Without Signing In (Pending or Uninstalled App)</h2>
    <p>If your registration is still pending approval, your device was revoked, or you have uninstalled DDFarm, email <a href="mailto:d.farm.expart@gmail.com">d.farm.expart@gmail.com</a> from or referencing your registered mobile number, dairy center name, and Farmer ID with subject <code>Account Deletion Request</code>.</p>

    <h2>3. Data Deleted vs. Statutorily Retained Records</h2>
    <ul>
      <li><strong>Deleted / Revoked:</strong> App sign-in access, registered personal mobile device bindings, active sessions, notification preferences, optional face-recognition biometric templates, and local cached profile drafts are revoked and purged upon verification within 30 days.</li>
      <li><strong>Retained for Financial &amp; Co-operative Audit Compliance:</strong> Historical milk collection ledger entries, settled payout receipts, advance/bonus postings, and immutable audit logs are retained only in cooperative accounting/tax archive form where mandated by law.</li>
    </ul>

    <div class="footer">
      <a href="/privacy">&larr; Privacy Policy</a>
      <span>&copy; 2026 DFarm Platform</span>
    </div>
  </main>
</body>
</html>`;
}
//# sourceMappingURL=publicPages.js.map