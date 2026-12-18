import React from 'react'
import clsx from 'clsx'

export type BadgeVariant =
  | 'approved'
  | 'pending'
  | 'rejected'
  | 'active'
  | 'inactive'
  | 'cow'
  | 'buffalo'
  | 'online'
  | 'offline'
  | 'warning'
  | 'neutral'

export interface ClayBadgeProps {
  variant?: BadgeVariant
  icon?: React.ReactNode
  className?: string
  children: React.ReactNode
}

export const ClayBadge: React.FC<ClayBadgeProps> = ({
  variant = 'neutral',
  icon,
  className = '',
  children,
}) => {
  const variantStyles: Record<BadgeVariant, string> = {
    approved: 'bg-[#E6F2EC] text-[#173F33] border border-[#DDE9DC]',
    active: 'bg-[#E6F2EC] text-[#173F33] border border-[#DDE9DC]',
    pending: 'bg-[#FBF6E8] text-[#8A6B2F] border border-[#C6A66A]/45',
    warning: 'bg-[#FBF6E8] text-[#8A6B2F] border border-[#C6A66A]/45',
    rejected: 'bg-red-50 text-red-800 border border-red-200',
    inactive: 'bg-[#F7F5EB] text-[#4B6358] border border-[#DDE9DC]',
    cow: 'bg-[#E6F2EC] text-[#173F33] border border-[#DDE9DC]',
    buffalo: 'bg-[#FBF6E8] text-[#1C2C25] border border-[#C6A66A]/45',
    online: 'bg-[#E6F2EC] text-[#173F33] border border-[#245844]/35',
    offline: 'bg-[#F7F5EB] text-[#4B6358] border border-[#DDE9DC]',
    neutral: 'bg-[#F7F5EB] text-[#4B6358] border border-[#DDE9DC]',
  }

  return (
    <span className={clsx('clay-badge', variantStyles[variant], className)}>
      {icon}
      <span>{children}</span>
    </span>
  )
}
