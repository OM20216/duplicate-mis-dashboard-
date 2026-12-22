/* ══════════════════════════════════════════════════
   AUTH — Microsoft sign-in + access control for the dashboard
   Same Azure AD app used by tracker-form.html. Access is
   allowlisted by email in ACCESS_MAP — anyone who signs in
   with a Microsoft account NOT listed here is denied, no
   matter what organization they belong to.
   ══════════════════════════════════════════════════ */

const ACCESS_MAP = {
  'inder@openmind.in': { role: 'admin' },
  'amandeep@openmind.in': { role: 'user', processes: ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC'] },
  'naveen@openmind.in': { role: 'user', processes: ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC'] },
  'reenu.gupta@openmind.in': { role: 'user', processes: ['Baxter'] },
  'sagarika@openmind.in': { role: 'user', processes: ['ResMed'] },
  'shivani@openmind.in': { role: 'user', processes: ['PSRI'] },
  'kajal@openmind.in': { role: 'user', processes: ['LOTS', 'Infres', 'VMM', 'Nihon', 'Facility'] },
  'deepansh@openmind.in': { role: 'user', processes: ['LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC'] },
  'harvinder@openmind.in': { role: 'user', processes: ['ONDC'] },
  'kapil@openmind.in': { role: 'user', processes: ['Baxter', 'ResMed', 'PSRI', 'LOTS', 'Infres', 'VMM', 'Nihon', 'Facility', 'ONDC'] },
  'rashmi@openmind.in': { role: 'user', processes: ['Baxter'] }
};

const authMsalConfig = {
  auth: {
    clientId: 'b8cda595-fd20-4d3c-a0e4-9cdf62af2028',
    authority: 'https://login.microsoftonline.com/common',
    redirectUri: window.location.origin + window.location.pathname
  },
  cache: { cacheLocation: 'sessionStorage', storeAuthStateInCookie: false }
};
const authLoginRequest = { scopes: ['User.Read', 'email', 'openid', 'profile'] };

/* Local development mode: loopback origins (localhost / 127.0.0.1) are not
   registered as SPA redirect URIs in Azure, so MSAL sign-in there fails with
   AADSTS50011. Use a local dev session on loopback only; all hosted origins
   continue to use real Microsoft sign-in unchanged.
   Optional: add ?devUser=someone@openmind.in to test another allowlisted role. */
const IS_LOCAL_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
const authMsalInstance = IS_LOCAL_DEV ? null : new msal.PublicClientApplication(authMsalConfig);
const DEV_AUTH_ACCOUNT = (() => {
  const email = (new URLSearchParams(window.location.search).get('devUser') || window.DEV_AUTH_EMAIL || 'inder@openmind.in').toLowerCase().trim();
  return { name: email.split('@')[0], username: email };
})();

const AUTH = {
  user: null,
  access: null,

  _resolve(account) {
    const email = (account.username || '').toLowerCase().trim();
    this.user = { name: account.name || email, email };
    this.access = ACCESS_MAP[email] || null;
    return this.access;
  },

  _devSignIn() {
    sessionStorage.removeItem('devAuthSignedOut');
    return this._resolve(DEV_AUTH_ACCOUNT);
  },

  /* Silently restores a prior session if one exists (page refresh, tab reopen).
     Returns the access entry if signed in AND allowlisted, otherwise null —
     null covers both "not signed in" and "signed in but not authorized",
     the caller distinguishes those via AUTH.user being set or not. */
  async restoreSession() {
    if (IS_LOCAL_DEV) {
      if (sessionStorage.getItem('devAuthSignedOut') === '1') return null;
      return this._devSignIn();
    }
    await authMsalInstance.initialize();
    await authMsalInstance.handleRedirectPromise();
    const accounts = authMsalInstance.getAllAccounts();
    if (!accounts.length) return null;
    authMsalInstance.setActiveAccount(accounts[0]);
    return this._resolve(accounts[0]);
  },

  async signIn() {
    if (IS_LOCAL_DEV) return this._devSignIn();
    const result = await authMsalInstance.loginPopup(authLoginRequest);
    authMsalInstance.setActiveAccount(result.account);
    return this._resolve(result.account);
  },

  async signOut() {
    if (IS_LOCAL_DEV) {
      sessionStorage.setItem('devAuthSignedOut', '1');
      this.user = null;
      this.access = null;
      return;
    }
    const account = authMsalInstance.getActiveAccount();
    try { await authMsalInstance.logoutPopup({ account }); } catch (err) { /* proceed regardless */ }
    this.user = null;
    this.access = null;
  },

  /* Where this user belongs — used to bounce a signed-in-but-wrong-page user
     (e.g. a Baxter-only account hitting admin.html) to where they should be.
     A user with access to multiple processes lands on the first one; the
     sidebar's process switcher (see process-init.js) lets them pick another. */
  homeUrl() {
    if (!this.access) return null;
    return this.access.role === 'admin' ? 'admin.html' : 'process.html?process=' + encodeURIComponent(this.access.processes[0]);
  },

  /* Blocks the page behind #authGate until a signed-in, allowlisted user
     satisfies `validate(access)`. validate returns:
       true          -> allowed, gate hidden, page proceeds
       a URL string  -> redirect there instead (wrong page for this account)
       falsy         -> access denied, gate shows a denial message
     Requires the host page to include the #authGate/#authGateMsg/#authGateAction
     markup (see index.html / process.html / admin.html). */
  async guardPage(validate) {
    const gate = document.getElementById('authGate');
    const gateMsg = document.getElementById('authGateMsg');
    const gateAction = document.getElementById('authGateAction');

    const hidePreloader = () => {
      const pre = document.getElementById('preloader');
      if (pre) pre.classList.add('hide');
    };

    const showSignIn = () => {
      hidePreloader();
      gate.style.display = 'flex';
      gateMsg.textContent = 'Sign in with your Microsoft account to continue.';
      gateAction.style.display = 'inline-flex';
      gateAction.innerHTML = '<i class="ti ti-login"></i> Sign in with Microsoft';
      gateAction.onclick = async () => {
        gateMsg.textContent = 'Signing in…';
        gateAction.style.display = 'none';
        try {
          await AUTH.signIn();
          resolveAccess();
        } catch (err) {
          gateMsg.textContent = 'Sign-in failed: ' + err.message;
          gateAction.style.display = 'inline-flex';
        }
      };
    };

    const showDenied = () => {
      hidePreloader();
      gate.style.display = 'flex';
      gateMsg.innerHTML = `Signed in as <strong>${AUTH.user.email}</strong>, but this account doesn't have access here.<br>Contact your admin if this is unexpected.`;
      gateAction.style.display = 'inline-flex';
      gateAction.innerHTML = '<i class="ti ti-logout"></i> Sign out';
      gateAction.onclick = async () => { await AUTH.signOut(); location.reload(); };
    };

    const resolveAccess = () => {
      if (!AUTH.access) { showDenied(); return false; }
      const result = validate(AUTH.access);
      if (result === true) {
        gate.style.display = 'none';
        const pre = document.getElementById('preloader');
        if (pre) pre.classList.remove('hide');
        return true;
      }
      if (typeof result === 'string') { location.href = result; return false; }
      showDenied();
      return false;
    };

    await AUTH.restoreSession();
    if (!AUTH.user) { showSignIn(); return false; }
    return resolveAccess();
  }
};
window.AUTH = AUTH;
