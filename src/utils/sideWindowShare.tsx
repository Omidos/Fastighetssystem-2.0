import React from 'react';

export const FASTIGHET_SIDEBAR_WINDOW_NAME = 'fastighet_lathund_sidebar';
let sharedSideWindowRef: Window | null = null;

export function buildOutlookComposeUrl(params: {
  to?: string;
  subject: string;
  body: string;
}): string {
  const qs = new URLSearchParams();
  if (params.to?.trim()) {
    qs.set('to', params.to.trim());
  }
  qs.set('subject', params.subject);
  qs.set('body', params.body);
  // Outlook decodes percent escapes but may leave form-encoded spaces (+) in the draft.
  const query = qs.toString().replace(/\+/g, '%20');
  return `https://outlook.office.com/mail/deeplink/compose?${query}`;
}

export function buildTeamsChatUrl(message?: string): string {
  if (!message || !message.trim()) {
    return 'https://teams.microsoft.com/l/chat/0/0';
  }
  const qs = new URLSearchParams({
    message,
  });
  return `https://teams.microsoft.com/l/chat/0/0?${qs.toString()}`;
}

export function openReusableSideWindow(url: string): Window | null {
  if (typeof window === 'undefined') return null;

  if (sharedSideWindowRef && !sharedSideWindowRef.closed) {
    try {
      sharedSideWindowRef.location.href = url;
      sharedSideWindowRef.focus();
      return sharedSideWindowRef;
    } catch {
      // Fallback to named window.open if cross-origin property access is restricted
    }
  }

  const width = 560;
  const availW = window.screen?.availWidth || window.innerWidth || 1280;
  const availH = window.screen?.availHeight || window.innerHeight || 900;
  const height = Math.max(560, Math.min(availH - 80, 860));
  const left = Math.max(0, Math.round(availW - width - 24));
  const features = `popup=yes,width=${width},height=${height},left=${left},top=40,resizable=yes,scrollbars=yes`;

  const win = window.open(url, FASTIGHET_SIDEBAR_WINDOW_NAME, features);
  if (win) {
    sharedSideWindowRef = win;
    try {
      win.focus();
    } catch {
      // ignore focus restrictions
    }
  }
  return win;
}

export const OutlookBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <rect x="8" y="5" width="13" height="14" rx="2" fill="#0078D4" />
    <path
      d="M8.5 7.5L14.5 12L20.5 7.5"
      stroke="#ffffff"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <rect x="2.5" y="7" width="10.5" height="10.5" rx="2" fill="#0364B8" />
    <ellipse cx="7.75" cy="12.25" rx="2.75" ry="3.1" stroke="#ffffff" strokeWidth="1.75" />
  </svg>
);

export const TeamsBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="17.5" cy="7" r="2.25" fill="#7B83EB" />
    <path
      d="M14.5 10.5H19.5C20.6 10.5 21.5 11.4 21.5 12.5V15.5C21.5 17.2 20.1 18.5 18.5 18.5H14.5V10.5Z"
      fill="#5059C9"
    />
    <circle cx="12.5" cy="6.25" r="2.75" fill="#6264A7" />
    <rect x="2.5" y="7.5" width="11" height="11" rx="2.2" fill="#464EB8" />
    <path
      d="M5.5 10.75H10.5M8 10.75V15.75"
      stroke="#ffffff"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);
