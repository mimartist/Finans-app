// Yükleme ekranı: dönen ve zıplayan madeni para
export default function CoinLoader({ text = 'Yükleniyor' }: { text?: string }) {
  return (
    <div className="flex items-center justify-center h-screen" style={{ color: 'var(--muted)' }}>
      <div className="flex flex-col items-center">
        <div className="coin-stage" aria-hidden>
          <div className="coin-jump">
            <div className="coin">
              <div className="coin-face coin-front">₺</div>
              <div className="coin-face coin-back">₺</div>
            </div>
          </div>
          <div className="coin-shadow" />
        </div>
        <div className="text-sm font-medium mt-4" role="status">{text}<span className="coin-dots" /></div>
      </div>
    </div>
  )
}
