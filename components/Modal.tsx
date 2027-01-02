'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  children: React.ReactNode
  onClose?: () => void      // verilirse dışına dokununca ve Esc ile kapanır
  label?: string
}

// Açık pencere sayısı: iç içe açılırsa arka plan kilidi en son kapananla kalkar
let acik = 0

// Bütün pencereler bundan geçer: telefonda alttan açılır, geniş ekranda ortada.
// body'ye taşınır ki sayfadaki animasyon ve katmanlar konumunu bozmasın.
export default function Modal({ children, onClose, label }: Props) {
  const [ready, setReady] = useState(false)
  const overlay = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    setReady(true)
    acik++
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current?.() }
    window.addEventListener('keydown', onKey)
    return () => {
      acik--
      if (acik === 0) document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // Klavye açılınca pencere klavyenin arkasında kalmasın
  useEffect(() => {
    const vv = window.visualViewport
    if (!ready || !vv) return
    const fit = () => {
      if (!overlay.current) return
      overlay.current.style.top = `${vv.offsetTop}px`
      overlay.current.style.height = `${vv.height}px`
    }
    fit()
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit)
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit) }
  }, [ready])

  if (!ready) return null
  return createPortal(
    <div ref={overlay} className="modal-overlay" onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose?.() }}>
      <div role="dialog" aria-modal="true" aria-label={label} className="modal-panel">
        <div className="modal-handle" aria-hidden="true" />
        {children}
      </div>
    </div>, document.body)
}
