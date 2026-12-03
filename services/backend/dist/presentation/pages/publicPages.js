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
      DFarm Platform processes operational information required to provision and manage dairy tenant workspaces,
      including dairy business details, administrator contact names, registered mobile numbers, email addresses,
      and milk procurement/settlement records entered by authorized dairy staff.
    </p>

    <h2>2. How We Use Information &amp; Google API Services</h2>
    <p>
      We use authorized contact details strictly to authenticate users, dispatch one-time passcodes (OTPs),
      and deliver single-use Primary Dairy Admin account activation invitations and operational notices.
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

    <h2>3. Data Security &amp; Tenant Isolation</h2>
    <p>
      Each dairy tenant operates with isolated PostgreSQL database boundaries. Sensitive credentials and
      beneficiary banking metadata are encrypted at rest using AES-256-GCM, and activation tokens are stored as
      cryptographic SHA-256 hashes.
    </p>

    <h2>4. Data Retention &amp; Contact</h2>
    <p>
      Records are retained only as required for dairy operations, financial audit compliance, and active tenant accounts.
      To request data corrections, deletion, or privacy support, contact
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
//# sourceMappingURL=publicPages.js.map