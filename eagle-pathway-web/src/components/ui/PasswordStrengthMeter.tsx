'use client';

import { validatePasswordStrength } from '@eagle-pathway/shared';
import { CheckCircle2, Circle } from 'lucide-react';

interface PasswordStrengthMeterProps {
  password: string;
}

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  const strength = validatePasswordStrength(password || '');

  const checklistItems = [
    { label: '8+ chars', pass: strength.isMinLength },
    { label: 'Upper & lower', pass: strength.hasUpper && strength.hasLower },
    { label: '1 number', pass: strength.hasNumber },
    { label: '1 special (!@#$)', pass: strength.hasSpecial },
  ];

  return (
    <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-600">Password Security Requirements:</span>
        <span
          className="font-bold"
          style={{ color: password ? strength.color : '#64748B' }}
        >
          {password ? strength.label : 'Required'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className="h-1.5 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: password && step <= strength.score ? strength.color : '#E2E8F0',
            }}
          />
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 pt-0.5">
        {checklistItems.map((item) => (
          <div key={item.label} className="flex items-center gap-1 text-[10px]">
            {item.pass ? (
              <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
            ) : (
              <Circle size={12} className="text-slate-400 shrink-0" />
            )}
            <span className={item.pass ? 'text-slate-800 font-semibold' : 'text-slate-500'}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
