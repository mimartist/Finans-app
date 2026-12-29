'use client'
import { useEffect, useRef, useState } from 'react'

// Değer değişince eski değerden yenisine yumuşakça sayar (≈0,6 sn).
// Hareket azaltma tercihi açıksa doğrudan yeni değeri gösterir.
export default function AnimatedNumber({ value, format, duration = 600 }: {
  value: number
  format: (n: number) => string
  duration?: number
}) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || from.current === value) { setShown(value); from.current = value; return }
    const start = performance.now(), a = from.current, b = value
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration)
      const e = 1 - Math.pow(1 - k, 3)
      setShown(a + (b - a) * e)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = b
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); from.current = b }
  }, [value, duration])
  return <>{format(shown)}</>
}
