// ATASO BOOK INDUSTRIES - Login & Password Reset Page
import { isConfigured, supabase } from './supabase-client.js';
import { showToast } from './ui.js';

export function renderLogin(container, onSuccess) {
  container.innerHTML = `
    <div class="auth-card">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;">
        <div class="brand-logo">A</div>
        <div>
          <h2 style="margin:0;font-size:17px;">ATASO BOOK INDUSTRIES</h2>
          <div class="text-muted" style="font-size:12px;">Complete Cheque Management System</div>
        </div>
      </div>

      ${!isConfigured ? `
        <div class="card" style="border-left:4px solid var(--warning);background:var(--warning-soft);margin-bottom:14px;">
          <strong>Setup Required:</strong> Update <code>config.js</code> with your new Supabase Project URL, Anon Public Key, and VAPID Public Key. See <code>docs/SETUP_AND_DEPLOYMENT.md</code>.
        </div>
      ` : ''}

      <form id="login-form">
        <div class="form-group">
          <label class="form-label">Email Address</label>
          <input type="email" id="login-email" class="input" required placeholder="user@atasobook.lk" autocomplete="username" />
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          <input type="password" id="login-password" class="input" required placeholder="••••••••" autocomplete="current-password" />
        </div>
        <button type="submit" class="btn btn-primary w-full" id="btn-login-submit" ${!isConfigured ? 'disabled' : ''}>
          Sign In
        </button>
      </form>

      <div style="margin-top:12px;text-align:center;">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-forgot-pw" ${!isConfigured ? 'disabled' : ''}>
          Forgot Password?
        </button>
      </div>
      <div class="text-muted" style="margin-top:16px;font-size:11px;text-align:center;">
        No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.<br/>
        Tel: 0777 860 495 / 0777 278 126 / 0773 666 939
      </div>
    </div>
  `;

  if (!isConfigured) return;

  container.querySelector('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#btn-login-submit');
    btn.disabled = true;
    btn.textContent = 'Signing in...';
    try {
      const email = container.querySelector('#login-email').value.trim();
      const password = container.querySelector('#login-password').value;
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await onSuccess();
    } catch (err) {
      showToast(err.message || 'Sign in failed', 'error');
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  };

  container.querySelector('#btn-forgot-pw').onclick = async () => {
    const email = container.querySelector('#login-email').value.trim();
    if (!email) {
      showToast('Enter your email address first.', 'warning');
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname,
    });
    if (error) showToast(error.message, 'error');
    else showToast('Password reset link sent to your email.', 'success');
  };
}
