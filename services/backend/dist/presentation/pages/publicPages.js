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
  <title>DDFarm &mdash; Account &amp; Data Deletion</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; max-width: 780px; margin: 36px auto; padding: 0 20px; color: #1f2937; background: #fafaf9; }
    main { background: #ffffff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 28px; }
    h1 { color: #064e3b; margin-top: 0; }
    h2 { color: #065f46; font-size: 1.12rem; margin-top: 1.6rem; }
    a { color: #047857; }
    .card { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; margin-top: 14px; }
    label { display: block; font-size: 0.9rem; font-weight: 600; margin-top: 10px; margin-bottom: 4px; color: #0f172a; }
    input, select, textarea { width: 100%; box-sizing: border-box; padding: 9px 10px; border: 1px solid #cbd5e1; border-radius: 7px; font-size: 0.95rem; background: #fff; }
    button { margin-top: 12px; background: #065f46; color: #ffffff; border: none; border-radius: 7px; padding: 9px 14px; font-weight: 600; cursor: pointer; }
    button.secondary { background: #0f766e; }
    .status-box { margin-top: 12px; padding: 10px 12px; border-radius: 8px; font-size: 0.92rem; display: none; }
    .status-box.visible { display: block; }
    .status-box.ok { background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; }
    .status-box.err { background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; }
    .footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #e7e5e4; display: flex; justify-content: space-between; font-size: 0.9rem; color: #57534e; }
  </style>
</head>
<body>
  <main>
    <h1>DDFarm Account &amp; Data Deletion</h1>
    <p><strong>DDFarm</strong> (DFarm Platform) allows farmers, cooperative members, and dairy staff to request deletion of their app account and optional facial recognition templates without reinstalling the DDFarm mobile app.</p>

    <h2>1. Request Account &amp; Biometric Deletion Online (No App Reinstall Required)</h2>
    <div class="card">
      <p>Complete two-step OTP verification to your registered mobile number to initiate an audited deletion request right from the web:</p>
      <form id="ddfarm-deletion-form">
        <label for="del-mobile">Registered Mobile Number (10-digit or +91)</label>
        <input id="del-mobile" name="mobileNumber" type="tel" autocomplete="tel" placeholder="+9198XXXXXXXX" required />
        <button id="del-send-otp" type="button" class="secondary">Send Verification Code (OTP)</button>

        <label for="del-otp">6-Digit Verification Code</label>
        <input id="del-otp" name="otp" type="text" inputmode="numeric" maxlength="6" placeholder="123456" required />

        <label for="del-scope">Deletion Scope</label>
        <select id="del-scope" name="scope">
          <option value="FULL_ACCOUNT">Full App Account &amp; Biometric Templates</option>
          <option value="BIOMETRIC_ONLY">Facial Biometric Templates Only (Keep Sign-In)</option>
        </select>

        <label for="del-dairy">Dairy Cooperative / Center Name (Optional)</label>
        <input id="del-dairy" name="dairyHint" type="text" maxlength="160" placeholder="Optional dairy name or center code" />

        <label for="del-reason">Additional Details (Optional)</label>
        <textarea id="del-reason" name="reason" rows="2" maxlength="500" placeholder="Optional reason for request"></textarea>

        <button id="del-submit" type="submit">Verify &amp; Submit Deletion Request</button>
      </form>
      <div id="del-feedback" class="status-box" role="status" aria-live="polite"></div>
    </div>

    <h2>2. Check Existing Deletion Request Status</h2>
    <div class="card">
      <form id="ddfarm-status-form">
        <label for="stat-ref">Reference Code (e.g., DEL-20261218-AB12CD)</label>
        <input id="stat-ref" name="referenceCode" type="text" placeholder="DEL-YYYYMMDD-XXXXXX" required />

        <label for="stat-mobile">Registered Mobile Number</label>
        <input id="stat-mobile" name="mobileNumber" type="tel" placeholder="+9198XXXXXXXX" required />
        <button id="stat-send-otp" type="button" class="secondary">Send Status Verification OTP</button>

        <label for="stat-otp">6-Digit Status OTP</label>
        <input id="stat-otp" name="otp" type="text" inputmode="numeric" maxlength="6" placeholder="123456" required />

        <button id="stat-submit" type="submit">Check Request Status</button>
      </form>
      <div id="stat-feedback" class="status-box" role="status" aria-live="polite"></div>
    </div>

    <h2>3. In-App Request &amp; Support Email Fallback</h2>
    <ul>
      <li><strong>Inside DDFarm App:</strong> Approved farmers (open <strong>Profile</strong>) and dairy staff (open <strong>More</strong>) can tap <strong>Request Account &amp; Biometric Deletion</strong> to log an authenticated <code>ACCOUNT_ACCESS</code> request linked directly to their dairy&apos;s compliance queue.</li>
      <li><strong>Support Email Fallback:</strong> If SMS verification is unavailable in your region, email <a href="mailto:d.farm.expart@gmail.com">d.farm.expart@gmail.com</a> from or referencing your registered mobile number, dairy center name, and Farmer ID with subject <code>Account Deletion Request</code>.</li>
    </ul>

    <h2>4. Data Deleted vs. Statutorily Retained Records &amp; Processing Timeline</h2>
    <ul>
      <li><strong>Deleted / Revoked Upon Completion:</strong> App login access, registered mobile device bindings, active sessions/tokens, notification preferences, optional facial recognition vector templates, biometric consent grants, and non-financial cached profile drafts are permanently revoked and purged.</li>
      <li><strong>Retained for Financial, Tax &amp; Co-operative Audit Compliance:</strong> Historical milk collection entries, customer ledger transactions, advances, bonuses, monthly bills, settled payout receipts, and immutable compliance audit logs are retained solely where required by cooperative accounting and tax regulations.</li>
      <li><strong>Verification &amp; SLA Expectations:</strong> Identity verification (via OTP or signed-in session) is mandatory before execution, and tenant isolation prevents cross-dairy modifications. Google Play requires deletion requests to be completed within a reasonably quick period (no universal day limit is imposed by Google Play); once verified, DDFarm adopts an internal operational target SLA of up to 30 calendar days with automated overdue escalation.</li>
    </ul>

    <div class="footer">
      <a href="/privacy">&larr; Privacy Policy</a>
      <span>&copy; 2026 DDFarm Platform</span>
    </div>
  </main>
  <script src="/account-deletion.js" defer></script>
</body>
</html>`;
}
export function renderAccountDeletionClientJs() {
    return `(function () {
  function showBox(el, ok, text) {
    if (!el) return;
    el.className = 'status-box visible ' + (ok ? 'ok' : 'err');
    el.textContent = text;
  }

  var delForm = document.getElementById('ddfarm-deletion-form');
  var delFeedback = document.getElementById('del-feedback');
  var delOtpBtn = document.getElementById('del-send-otp');
  if (delOtpBtn) {
    delOtpBtn.addEventListener('click', function () {
      var mobile = (document.getElementById('del-mobile') || {}).value || '';
      fetch('/api/v1/public/account-deletion/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: mobile, action: 'SUBMIT' })
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          showBox(delFeedback, res.ok, (res.d && (res.d.message || (res.d.error && res.d.error.message) || res.d.error)) || 'Verification code status updated.');
        })
        .catch(function (err) {
          showBox(delFeedback, false, 'Unable to reach verification service: ' + err.message);
        });
    });
  }

  if (delForm) {
    delForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var payload = {
        mobileNumber: (document.getElementById('del-mobile') || {}).value || '',
        otp: (document.getElementById('del-otp') || {}).value || '',
        scope: (document.getElementById('del-scope') || {}).value || 'FULL_ACCOUNT',
        dairyHint: (document.getElementById('del-dairy') || {}).value || '',
        reason: (document.getElementById('del-reason') || {}).value || ''
      };
      fetch('/api/v1/public/account-deletion/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.ok && res.d && res.d.data) {
            var info = res.d.data;
            showBox(
              delFeedback,
              true,
              'Reference: ' + info.referenceCode + ' | Status: ' + info.status +
                (info.isDuplicate ? ' (existing open request replayed)' : '') +
                ' | Internal SLA Target: ' + info.slaDueAt
            );
          } else {
            showBox(delFeedback, false, (res.d && ((res.d.error && res.d.error.message) || res.d.error || res.d.message)) || 'Submission failed.');
          }
        })
        .catch(function (err) {
          showBox(delFeedback, false, 'Request submission failed: ' + err.message);
        });
    });
  }

  var statForm = document.getElementById('ddfarm-status-form');
  var statFeedback = document.getElementById('stat-feedback');
  var statOtpBtn = document.getElementById('stat-send-otp');
  if (statOtpBtn) {
    statOtpBtn.addEventListener('click', function () {
      var mobile = (document.getElementById('stat-mobile') || {}).value || '';
      fetch('/api/v1/public/account-deletion/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: mobile, action: 'STATUS' })
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          showBox(statFeedback, res.ok, (res.d && (res.d.message || (res.d.error && res.d.error.message) || res.d.error)) || 'Verification code status updated.');
        })
        .catch(function (err) {
          showBox(statFeedback, false, 'Unable to reach status service: ' + err.message);
        });
    });
  }

  if (statForm) {
    statForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var payload = {
        referenceCode: (document.getElementById('stat-ref') || {}).value || '',
        mobileNumber: (document.getElementById('stat-mobile') || {}).value || '',
        otp: (document.getElementById('stat-otp') || {}).value || ''
      };
      fetch('/api/v1/public/account-deletion/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.ok && res.d && res.d.data) {
            var info = res.d.data;
            showBox(
              statFeedback,
              true,
              'Reference: ' + info.referenceCode + ' | Status: ' + info.status + ' | Scope: ' + info.scope +
                (info.completedAt ? (' | Completed: ' + info.completedAt) : (' | Internal SLA Target: ' + info.slaDueAt))
            );
          } else {
            showBox(statFeedback, false, (res.d && ((res.d.error && res.d.error.message) || res.d.error || res.d.message)) || 'Status lookup failed.');
          }
        })
        .catch(function (err) {
          showBox(statFeedback, false, 'Status lookup failed: ' + err.message);
        });
    });
  }
})();`;
}
//# sourceMappingURL=publicPages.js.map