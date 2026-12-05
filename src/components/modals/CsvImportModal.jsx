import React, { useState, useRef } from 'react';
import { X, Upload, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR, todayISO } from '../../utils/format.js';
import { suggestCategoryForMerchant } from '../../utils/finance.js';
import SelectField from '../ui/SelectField.jsx';

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function normalizeCsvDate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const mon = dmy[2].padStart(2, '0');
    const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yr}-${mon}-${day}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  return todayISO();
}

function parseNum(v) {
  const clean = String(v || '').replace(/[₹,\s]/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export default function CsvImportModal() {
  const { vault, bulkImportTransactions, closeModal, showToast } = useApp();
  const accounts = (vault?.accounts || []).filter((a) => a.type !== 'DEBIT_CARD');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [filename, setFilename] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [dupCount, setDupCount] = useState(0);
  const fileRef = useRef(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        if (lines.length < 2) return showToast('CSV has no transaction rows.', 'warning');
        const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
        const findCol = (...names) => headers.findIndex((h) => names.some((n) => h.includes(n)));

        const dateIdx = findCol('date', 'txn date', 'value date');
        const descIdx = findCol('description', 'narration', 'particulars', 'merchant', 'remarks', 'details');
        const debitIdx = findCol('debit', 'withdrawal', 'dr', 'paid');
        const creditIdx = findCol('credit', 'deposit', 'cr', 'received');
        const amtIdx = findCol('amount', 'value');
        const typeIdx = findCol('type', 'dr/cr');

        const existingKeys = new Set(
          (vault?.transactions || []).map((t) => `${t.date}|${Number(t.amount).toFixed(2)}|${(t.merchant || '').trim().toLowerCase()}`)
        );

        const nextRows = [];
        let skippedDups = 0;

        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          if (!cols.length) continue;
          const date = normalizeCsvDate(dateIdx >= 0 ? cols[dateIdx] : '');
          const merchant = String(descIdx >= 0 ? cols[descIdx] : cols[1] || 'Statement Entry').trim() || 'Statement Entry';
          let type = 'EXPENSE';
          let amount = 0;

          if (debitIdx >= 0 || creditIdx >= 0) {
            const dr = debitIdx >= 0 ? Math.abs(parseNum(cols[debitIdx])) : 0;
            const cr = creditIdx >= 0 ? Math.abs(parseNum(cols[creditIdx])) : 0;
            if (cr > 0 && dr === 0) {
              type = 'INCOME';
              amount = cr;
            } else if (dr > 0) {
              type = 'EXPENSE';
              amount = dr;
            }
          }
          if (amount === 0 && amtIdx >= 0) {
            const rawAmt = parseNum(cols[amtIdx]);
            const rawType = typeIdx >= 0 ? String(cols[typeIdx] || '').toUpperCase() : '';
            if (rawType.includes('CR') || rawType.includes('INC') || rawAmt > 0 && rawType === 'CREDIT') {
              type = 'INCOME';
              amount = Math.abs(rawAmt);
            } else if (rawAmt < 0) {
              type = 'EXPENSE';
              amount = Math.abs(rawAmt);
            } else {
              amount = Math.abs(rawAmt);
              type = rawType.includes('INC') || rawType.includes('CR') ? 'INCOME' : 'EXPENSE';
            }
          }

          if (!amount || amount <= 0) continue;
          const key = `${date}|${amount.toFixed(2)}|${merchant.toLowerCase()}`;
          if (existingKeys.has(key)) {
            skippedDups++;
            continue;
          }
          existingKeys.add(key);

          const guessedCat = suggestCategoryForMerchant(vault, merchant, type) || (type === 'INCOME' ? 'Other Income' : 'Other');
          nextRows.push({
            date,
            type,
            amount,
            accountId,
            category: guessedCat,
            merchant: merchant.slice(0, 80),
            method: 'NETBANKING',
            notes: `Imported from ${file.name}`
          });
        }

        setParsedRows(nextRows);
        setDupCount(skippedDups);
        if (!nextRows.length) {
          showToast(skippedDups > 0 ? `All ${skippedDups} rows already exist.` : 'No valid rows detected in CSV.', 'info');
        }
      } catch (err) {
        showToast('Unable to parse CSV: ' + err.message, 'error');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!parsedRows.length || !accountId) return;
    await bulkImportTransactions(parsedRows.map((r) => ({ ...r, accountId })));
    closeModal();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Import Bank Statement (CSV)</h3>
          <p className="text-[11px] text-[#94A3B8] mt-0.5">Auto-categorizes known merchants &amp; skips duplicate entries</p>
        </div>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div>
          <label className="text-[11px] text-[#94A3B8] block mb-1">Target Account</label>
          <SelectField
            value={accountId}
            onChange={setAccountId}
            options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${formatINR(a.balance)})` }))}
          />
        </div>
        <div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full h-10 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700/70 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-2 transition"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{filename || 'Choose CSV File'}</span>
          </button>
        </div>
      </div>

      {parsedRows.length || dupCount > 0 ? (
        <div className="p-3.5 rounded-xl bg-obsidian/80 border border-slate-800 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> {parsedRows.length} new transaction(s) ready
            </span>
            {dupCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                <AlertTriangle className="w-3 h-3" /> {dupCount} duplicate(s) skipped
              </span>
            ) : null}
          </div>
          <div className="max-h-44 overflow-y-auto space-y-1.5">
            {parsedRows.slice(0, 15).map((r, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-card border border-slate-800/80 text-[11px]">
                <div className="min-w-0">
                  <p className="text-slate-200 truncate font-medium">{r.merchant}</p>
                  <p className="text-[10px] text-[#94A3B8]">{r.date} · {r.category}</p>
                </div>
                <span className={`font-semibold tabular-nums shrink-0 ${r.type === 'INCOME' ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {r.type === 'INCOME' ? '+' : '-'}{formatINR(r.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <button
        type="button"
        disabled={!parsedRows.length}
        onClick={handleImport}
        className="w-full h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition"
      >
        Import {parsedRows.length > 0 ? `${parsedRows.length} Transactions` : 'CSV Transactions'}
      </button>
    </div>
  );
}
