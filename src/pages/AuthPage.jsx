import React, { useState } from 'react';
import { api } from '../api/client.js';
import { useApp } from '../context/AppContext.jsx';
import KoshLogo from '../components/ui/KoshLogo.jsx';
import SelectField from '../components/ui/SelectField.jsx';
import DateField from '../components/ui/DateField.jsx';

const QUESTIONS = [
  "What is your mother's maiden name?",
  'What was the name of your first school?',
  'What city were you born in?',
  "What was your first pet's name?",
  'What is your favorite childhood nickname?'
];

export default function AuthPage() {
  const { handleAuthSuccess } = useApp();
  const [view, setView] = useState('auth'); // 'auth' | 'forgot-email' | 'forgot-reset' | 'signup-recovery'
  const [mode, setMode] = useState('login'); // 'login' | 'signup'

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNo, setMobileNo] = useState('');
  const [dob, setDob] = useState('');
  const [password, setPassword] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState(QUESTIONS[0]);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [authMsg, setAuthMsg] = useState({ text: '', isSuccess: false });
  const [submitting, setSubmitting] = useState(false);

  const [signupRes, setSignupRes] = useState(null);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [recoveryCtx, setRecoveryCtx] = useState(null);
  const [usingRecoveryCode, setUsingRecoveryCode] = useState(false);
  const [verifyInput, setVerifyInput] = useState('');
  const [newQuestion, setNewQuestion] = useState(QUESTIONS[0]);
  const [newAnswer, setNewAnswer] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthMsg({ text: '', isSuccess: false });
    if (mode === 'signup' && !securityAnswer.trim()) {
      setAuthMsg({ text: 'Please enter a security answer for future password recovery.', isSuccess: false });
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const res = await api.register({ name, email, mobileNo, dob, password, securityQuestion, securityAnswer });
        setSignupRes(res);
        setView('signup-recovery');
      } else {
        const res = await api.login({ email, password });
        await handleAuthSuccess(res, res.session?.role === 'admin' ? 'admin' : 'app');
      }
    } catch (err) {
      setAuthMsg({ text: err.message, isSuccess: false });
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotLookup = async (e) => {
    e.preventDefault();
    setForgotMsg('');
    setSubmitting(true);
    try {
      const res = await api.forgotLookup(forgotEmail);
      setRecoveryCtx(res);
      setUsingRecoveryCode(false);
      setVerifyInput('');
      setNewPassword('');
      setConfirmPassword('');
      setView('forgot-reset');
    } catch (err) {
      setForgotMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotReset = async (e) => {
    e.preventDefault();
    setForgotMsg('');
    if (!recoveryCtx) return;
    setSubmitting(true);
    try {
      await api.forgotReset({
        email: recoveryCtx.email,
        verificationInput: verifyInput,
        useRecoveryCode: usingRecoveryCode,
        newPassword,
        confirmPassword,
        newSecurityQuestion: newQuestion,
        newSecurityAnswer: newAnswer
      });
      setEmail(recoveryCtx.email);
      setPassword('');
      setMode('login');
      setView('auth');
      setAuthMsg({ text: 'Password reset successfully! Sign in with your new password.', isSuccess: true });
    } catch (err) {
      setForgotMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid place-items-center p-4 sm:p-6 bg-obsidian">
      <main className="w-full max-w-[410px] kosh-card p-6 sm:p-8">
        <header className="text-center mb-6">
          <span className="inline-block text-[10px] font-bold tracking-widest uppercase text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 rounded-full mb-3">
            Personal Finance OS
          </span>
          <KoshLogo variant="full" className="h-10 w-auto mx-auto" />
          <p className="text-xs text-[#94A3B8] mt-2">
            {view === 'auth'
              ? (mode === 'login' ? 'Sign in to manage your personal finances' : 'Create your personal Kosh account')
              : view === 'signup-recovery'
                ? 'Save your personal recovery code'
                : 'Reset your Kosh password'}
          </p>
        </header>

        {view === 'signup-recovery' && signupRes ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-1.5">
              <p className="text-xs font-semibold text-emerald-300">Account Created — Personal Recovery Code</p>
              <p className="font-mono text-base font-bold text-white tracking-wider select-all">{signupRes.recoveryCode}</p>
              <p className="text-[11px] text-[#94A3B8]">Save this code securely. You can use it anytime with Forgot Password.</p>
            </div>
            <button
              type="button"
              onClick={() => handleAuthSuccess(signupRes, 'app')}
              className="w-full h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition"
            >
              Continue to Kosh
            </button>
          </div>
        ) : null}

        {view === 'auth' ? (
          <div>
            <div className="grid grid-cols-2 bg-obsidian border border-slate-800 rounded-xl p-1 mb-5">
              <button
                type="button"
                onClick={() => { setMode('login'); setAuthMsg({ text: '', isSuccess: false }); }}
                className={`py-2 rounded-lg text-xs font-semibold transition ${mode === 'login' ? 'bg-card text-[#F1F5F9]' : 'text-[#94A3B8]'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setAuthMsg({ text: '', isSuccess: false }); }}
                className={`py-2 rounded-lg text-xs font-semibold transition ${mode === 'signup' ? 'bg-card text-[#F1F5F9]' : 'text-[#94A3B8]'}`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3.5" noValidate>
              {mode === 'signup' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1">Full Name</label>
                    <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your full name" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-[#F1F5F9] focus:outline-none" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1">Mobile Number</label>
                      <input type="tel" value={mobileNo} onChange={(e) => setMobileNo(e.target.value)} placeholder="+91 9876543210" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-[#F1F5F9] focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1">Date of Birth</label>
                      <DateField value={dob} onChange={setDob} placeholder="Select DOB" clearable />
                    </div>
                  </div>
                </>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-[#94A3B8] mb-1">Email Address</label>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-[#F1F5F9] focus:outline-none" />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-[#94A3B8]">Password</label>
                  {mode === 'login' ? (
                    <button
                      type="button"
                      onClick={() => { setForgotEmail(email.trim()); setForgotMsg(''); setView('forgot-email'); }}
                      className="text-xs font-semibold text-emerald-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  ) : null}
                </div>
                <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-[#F1F5F9] focus:outline-none" />
              </div>

              {mode === 'signup' ? (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1">Security Question (for password reset)</label>
                    <SelectField value={securityQuestion} onChange={setSecurityQuestion} options={QUESTIONS} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1">Security Answer</label>
                    <input type="text" required value={securityAnswer} onChange={(e) => setSecurityAnswer(e.target.value)} placeholder="Remember this to recover your password" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-[#F1F5F9] focus:outline-none" />
                  </div>
                </div>
              ) : null}

              {authMsg.text ? (
                <p className={`text-xs ${authMsg.isSuccess ? 'text-emerald-300' : 'text-rose-400'}`}>{authMsg.text}</p>
              ) : null}

              <button type="submit" disabled={submitting} className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition">
                {submitting ? 'Please wait...' : (mode === 'login' ? 'Sign In' : 'Create Account')}
              </button>
            </form>
          </div>
        ) : null}

        {view === 'forgot-email' ? (
          <form onSubmit={handleForgotLookup} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Registered Email Address</label>
              <input type="email" required value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@example.com" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-[#F1F5F9] focus:outline-none" />
            </div>
            {forgotMsg ? <p className="text-xs text-rose-400">{forgotMsg}</p> : null}
            <button type="submit" disabled={submitting} className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition">
              {submitting ? 'Checking...' : 'Continue'}
            </button>
            <button type="button" onClick={() => setView('auth')} className="w-full h-10 rounded-xl border border-slate-700/60 text-xs font-semibold text-[#94A3B8] hover:text-[#F1F5F9] transition">
              Back to Sign In
            </button>
          </form>
        ) : null}

        {view === 'forgot-reset' && recoveryCtx ? (
          <form onSubmit={handleForgotReset} className="space-y-3.5">
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
              <span className="text-[#F1F5F9] truncate">{recoveryCtx.email}</span>
              <button type="button" onClick={() => { setForgotMsg(''); setView('forgot-email'); }} className="text-emerald-400 font-semibold hover:underline shrink-0">Change</button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#94A3B8]">
                  {usingRecoveryCode && recoveryCtx.hasRecoveryCode
                    ? 'Recovery Code'
                    : recoveryCtx.hasSecurityQuestion
                      ? 'Security Question'
                      : 'Account Verification'}
                </label>
                {recoveryCtx.hasRecoveryCode ? (
                  <button
                    type="button"
                    onClick={() => { setUsingRecoveryCode((v) => !v); setVerifyInput(''); setForgotMsg(''); }}
                    className="text-[11px] font-semibold text-emerald-400 hover:underline"
                  >
                    {usingRecoveryCode ? (recoveryCtx.hasSecurityQuestion ? 'Use security question' : 'Verify with full name') : 'Use recovery code'}
                  </button>
                ) : null}
              </div>

              <p className="text-xs text-slate-200 bg-obsidian/70 border border-slate-800 rounded-xl p-2.5 mb-2">
                {usingRecoveryCode && recoveryCtx.hasRecoveryCode
                  ? 'Enter your personal recovery code (format: KOSH-XXXX-XXXX).'
                  : recoveryCtx.hasSecurityQuestion
                    ? recoveryCtx.securityQuestion
                    : 'No security question set on this account yet. Enter the Full Name registered on this account.'}
              </p>

              <input
                type="text"
                required
                value={verifyInput}
                onChange={(e) => setVerifyInput(e.target.value)}
                placeholder={usingRecoveryCode ? 'KOSH-XXXX-XXXX' : recoveryCtx.hasSecurityQuestion ? 'Enter your security answer' : 'Enter registered full name'}
                className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-[#F1F5F9] focus:outline-none"
              />
            </div>

            {!usingRecoveryCode && !recoveryCtx.hasSecurityQuestion ? (
              <div className="space-y-2.5 pt-1 border-t border-slate-800">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Set a Security Question (for future resets)</label>
                  <SelectField value={newQuestion} onChange={setNewQuestion} options={QUESTIONS} />
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Security Answer</label>
                  <input type="text" value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} placeholder="Enter your security answer" className="w-full bg-obsidian border border-slate-700/70 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
                </div>
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">New Password</label>
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Min 8 chars with letter & number" className="w-full bg-obsidian border border-slate-700/70 rounded-xl px-3.5 py-2.5 text-xs text-[#F1F5F9]" />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1">Confirm New Password</label>
              <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter new password" className="w-full bg-obsidian border border-slate-700/70 rounded-xl px-3.5 py-2.5 text-xs text-[#F1F5F9]" />
            </div>

            {forgotMsg ? <p className="text-xs text-rose-400">{forgotMsg}</p> : null}

            <button type="submit" disabled={submitting} className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition">
              {submitting ? 'Updating...' : 'Reset Password'}
            </button>
            <button type="button" onClick={() => setView('auth')} className="w-full h-10 rounded-xl border border-slate-700/60 text-xs font-semibold text-[#94A3B8] hover:text-[#F1F5F9] transition">
              Back to Sign In
            </button>
          </form>
        ) : null}

        <footer className="mt-6 pt-4 border-t border-slate-800/80 text-center">
          <small className="text-[11px] text-[#94A3B8]">Private server-backed authentication &amp; vault</small>
        </footer>
      </main>
    </div>
  );
}
