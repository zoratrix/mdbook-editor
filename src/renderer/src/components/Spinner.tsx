// Индикатор загрузки (CSS-анимация, без картинок и интернета).
export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <span
      className={className ? `spinner ${className}` : 'spinner'}
      style={{ width: size, height: size }}
      role="status"
      aria-label="Загрузка"
    />
  )
}
