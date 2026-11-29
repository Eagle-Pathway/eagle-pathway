'use client';

import React, { useState, useEffect } from 'react';

export interface AvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
}

// In-memory set of URLs that have previously failed to prevent retrying and flashing
const failedUrlCache = new Set<string>();

export function getInitials(name?: string | null, email?: string | null): string {
  if (name?.trim()) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  if (email?.trim()) {
    return email.slice(0, 2).toUpperCase();
  }
  return 'EP';
}

const sizeClasses = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

export default function Avatar({
  src,
  name,
  email,
  size = 'md',
  className = '',
  referrerPolicy = 'no-referrer',
}: AvatarProps) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  // Validate URL format
  const trimmedSrc = src?.trim();
  const isValidUrl =
    !!trimmedSrc &&
    trimmedSrc !== 'null' &&
    trimmedSrc !== 'undefined' &&
    (trimmedSrc.startsWith('http://') ||
      trimmedSrc.startsWith('https://') ||
      trimmedSrc.startsWith('/') ||
      trimmedSrc.startsWith('data:'));

  useEffect(() => {
    if (!isValidUrl || !trimmedSrc) {
      setHasError(true);
      setImageLoaded(false);
      return;
    }

    if (failedUrlCache.has(trimmedSrc)) {
      setHasError(true);
      setImageLoaded(false);
      return;
    }

    let isMounted = true;
    const img = new window.Image();
    img.referrerPolicy = referrerPolicy;
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      if (isMounted) {
        setImageLoaded(true);
        setHasError(false);
      }
    };

    img.onerror = () => {
      failedUrlCache.add(trimmedSrc);
      if (isMounted) {
        setHasError(true);
        setImageLoaded(false);
      }
    };

    img.src = trimmedSrc;

    return () => {
      isMounted = false;
    };
  }, [trimmedSrc, isValidUrl, referrerPolicy]);

  const initials = getInitials(name, email);
  const sizeClass = sizeClasses[size] || sizeClasses.md;

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full font-bold select-none overflow-hidden flex-shrink-0 bg-brand-gold/20 text-brand-gold ring-1 ring-brand-gold/30 ${sizeClass} ${className}`}
      aria-label={name || email || 'User Avatar'}
    >
      {/* Fallback initials always present underneath */}
      <span className="font-bold tracking-tight">{initials}</span>

      {/* Render image only when verified to load cleanly */}
      {isValidUrl && imageLoaded && !hasError && (
        <img
          src={trimmedSrc}
          alt=""
          referrerPolicy={referrerPolicy}
          crossOrigin="anonymous"
          className="absolute inset-0 w-full h-full object-cover rounded-full transition-opacity duration-200"
        />
      )}
    </div>
  );
}
