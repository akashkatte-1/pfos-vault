import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../api/client.js';
import { useApp } from '../../context/AppContext.jsx';
import SelectField from '../ui/SelectField.jsx';

const QUESTIONS = [
  "What is your mother's maiden name?",
  'What was the name of your first school?',
  'What city were you born in?',
  "What was your first pet's name?",
  'What is your favorite childhood nickname?'
];

export default function PasswordSecurityModal() {
  const { recoveryStatus, setRecoveryStatus, closeModal, showToast } = useApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState(recoveryStatus?.securityQuestion || QUESTIONS[0]);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    try {
      await api.changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      showToast('Password updated successfully.');
      closeModal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRecoveryUpdate = async (e) => {
    e.preventDefault();
    if (!securityAnswer.trim()) return showToast('Enter a security answer to save.', 'warning');
    try {
      const res = await api.updateRecoverySettings({ securityQuestion, securityAnswer: securityAnswer.trim(), regenerateRecoveryCode: false });
      setRecoveryStatus(res.recoveryStatus);
      if (res.recoveryCode) setGeneratedCode(res.recoveryCode);
      setSecurityAnswer('');
      showToast('Recovery security question saved.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleGenerateCode = async () => {
    try {
      const res = await api.updateRecoverySettings({ regenerateRecoveryCode: true });
      setRecoveryStatus(res.recoveryStatus);
      if (res.recoveryCode) setGeneratedCode(res.recoveryCode);
      showToast('New recovery code generated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Password &amp; Account Recovery</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>

      {generatedCode ? (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 mb-4 space-y-1">
          <p className="text-[11px] font-semibold text-emerald-300">Save Your Recovery Code</p>
          <p className="font-mono text-sm font-bold text-white tracking-wider select-all">{generatedCode}</p>
          <p className="text-[10px] text-slate-300">Keep this code safe — you can use it anytime on Forgot Password.</p>
        </div>
      ) : null}

      <form onSubmit={handlePasswordChange} className="space-y-2.5 pb-4 mb-4 border-b border-slate-800">
        <p className="text-xs font-semibold text-[#F1F5F9]">Change Password</p>
        <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Current Password" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
        <div className="grid grid-cols-2 gap-2">
          <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New Password (8+ chars)" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
          <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm Password" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
        </div>
        <button type="submit" className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Update Password</button>
      </form>

      <form onSubmit={handleRecoveryUpdate} className="space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-[#F1F5F9]">Forgot-Password Recovery Setup</p>
          <span className={`text-[10px] px-2 py-0.5 rounded-full ${recoveryStatus?.hasSecurityQuestion ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
            {recoveryStatus?.hasSecurityQuestion ? 'Configured' : 'Not Set'}
          </span>
        </div>
        <SelectField value={securityQuestion} onChange={setSecurityQuestion} options={QUESTIONS} />
        <input
          type="text"
          value={securityAnswer}
          onChange={(e) => setSecurityAnswer(e.target.value)}
          placeholder={recoveryStatus?.hasSecurityQuestion ? 'Enter new answer to update' : 'Enter security answer'}
          className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]"
        />
        <div className="flex gap-2">
          <button type="submit" className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs">Save Security Q&amp;A</button>
          <button type="button" onClick={handleGenerateCode} className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 font-semibold text-xs">New Recovery Code</button>
        </div>
      </form>
    </div>
  );
}
