import React, { useId } from 'react';
import { useTheme } from '../../context/ThemeContext';

interface LogoProps {
  className?: string;
  variant?: 'auto' | 'light' | 'dark';
}

export const Logo: React.FC<LogoProps> = ({ className = 'h-8 w-auto', variant = 'auto' }) => {
  const { isLight: themeIsLight } = useTheme();
  const isLight = variant === 'auto' ? themeIsLight : variant === 'light';
  const uid = useId().replace(/:/g, '');
  const gradId = `mbx-indigo-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 60"
      fill="none"
      className={`${className} transition-colors duration-200 select-none`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={isLight ? '#4F46E5' : '#6366F1'} />
          <stop offset="100%" stopColor={isLight ? '#2563EB' : '#3B82F6'} />
        </linearGradient>
      </defs>

      {/* Architectural M Emblem */}
      <rect
        x="4"
        y="6"
        width="48"
        height="48"
        rx="12"
        fill={isLight ? '#EEF2FF' : 'rgba(99, 102, 241, 0.14)'}
        stroke={isLight ? '#C7D2FE' : 'rgba(129, 140, 248, 0.28)'}
        strokeWidth="1.2"
      />
      <path
        d="M16 40V23C16 18.8 19.3 15.5 23.4 15.5C26.4 15.5 28.8 17.6 30 20.5C31.2 17.6 33.6 15.5 36.6 15.5C40.7 15.5 44 18.8 44 23V40"
        stroke={`url(#${gradId})`}
        strokeWidth="4.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* Brand Wordmark */}
      <text
        x="64"
        y="27"
        fontFamily="'Inter', 'Plus Jakarta Sans', sans-serif"
        fontSize="20"
        fontWeight="700"
        fill={isLight ? '#0F172A' : '#FAFAFA'}
        letterSpacing="-0.025em"
      >
        Multibanca
      </text>

      <text
        x="64"
        y="46"
        fontFamily="'Inter', 'Plus Jakarta Sans', sans-serif"
        fontSize="15"
        fontWeight="600"
        fill={isLight ? '#4F46E5' : '#818CF8'}
        letterSpacing="0.02em"
      >
        EXPRESS
      </text>
    </svg>
  );
};

export default Logo;
