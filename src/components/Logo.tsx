import React from 'react';

interface LogoProps {
  className?: string;
  size?: number;
  showText?: boolean;
}

export const Logo: React.FC<LogoProps> = ({
  className = '',
  size = 40,
  showText = true
}) => {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="relative group">
        <div className="relative overflow-hidden rounded-2xl">
          <img
            src="/jumas-192.png"
            alt="JUMAS Logo"
            width={size}
            height={size}
            className="relative z-10 rounded-xl object-contain"
          />
        </div>
      </div>
      {showText && (
        <div className="flex flex-col">
          <span
            className="font-black tracking-tighter text-jumas-blue leading-none"
            style={{ fontSize: size * 0.45 }}
          >
            JUMAS
          </span>
          <span
            className="font-bold tracking-[0.3em] text-jumas-green leading-none mt-1 uppercase"
            style={{ fontSize: size * 0.15 }}
          >
            Cancioneiro
          </span>
        </div>
      )}
    </div>
  );
};
