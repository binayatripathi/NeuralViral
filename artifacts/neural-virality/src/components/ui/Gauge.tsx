import React from "react";
import { cn } from "@/lib/utils";

interface GaugeProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function Gauge({ value, size = 180, strokeWidth = 14, className }: GaugeProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const clampedValue = Math.min(100, Math.max(0, value));
  const offset = circumference - (clampedValue / 100) * circumference;

  const isHigh = value >= 80;
  const isMedium = value >= 50 && value < 80;
  
  let gradientColors = { start: "hsl(var(--primary))", end: "hsl(var(--accent))" };
  if (isHigh) gradientColors = { start: "#00f0ff", end: "#b026ff" };
  else if (isMedium) gradientColors = { start: "#fbbf24", end: "#f59e0b" };
  else gradientColors = { start: "hsl(var(--destructive))", end: "#ef4444" };

  return (
    <div 
      className={cn("relative flex items-center justify-center rounded-full", className)} 
      style={{ width: size, height: size }}
    >
      <svg className="absolute transform -rotate-90 drop-shadow-2xl" width={size} height={size}>
        <circle 
          cx={size/2} 
          cy={size/2} 
          r={radius} 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={strokeWidth} 
          className="text-white/5" 
        />
        <circle 
          cx={size/2} 
          cy={size/2} 
          r={radius} 
          fill="none" 
          stroke="url(#gauge-gradient)" 
          strokeWidth={strokeWidth} 
          strokeDasharray={circumference} 
          strokeDashoffset={offset} 
          className={cn(
            "transition-all duration-1000 ease-out drop-shadow-[0_0_15px_rgba(0,240,255,0.5)]"
          )} 
          strokeLinecap="round" 
        />
        <defs>
          <linearGradient id="gauge-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradientColors.start} />
            <stop offset="100%" stopColor={gradientColors.end} />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute flex flex-col items-center justify-center">
        <span className="text-5xl font-display font-extrabold tracking-tighter text-white drop-shadow-lg">
          {Math.round(value)}
        </span>
        <span className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mt-1">
          Virality Score
        </span>
      </div>
    </div>
  );
}
