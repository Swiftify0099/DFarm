import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { ClayCard } from './ClayCard'

export interface ClayModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
}

export const ClayModal: React.FC<ClayModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'md',
}) => {
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current()
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  if (!isOpen) return null

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#1C2C25]/45 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className={`relative w-full ${maxWidthClasses[maxWidth]} my-8 z-10 animate-in fade-in zoom-in-95 duration-150`}>
        <ClayCard className="shadow-2xl border-[#DDE9DC] !p-6 sm:!p-8">
          <div className="flex items-start justify-between pb-4 border-b border-[#DDE9DC] mb-5">
            <div>
              <h3 className="text-xl font-bold text-[#173F33]">{title}</h3>
              {subtitle && <p className="text-xs text-[#4B6358] mt-1">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-lg text-[#4B6358] hover:text-[#1C2C25] hover:bg-[#DDE9DC]/50 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
          <div>{children}</div>
        </ClayCard>
      </div>
    </div>
  )
}
