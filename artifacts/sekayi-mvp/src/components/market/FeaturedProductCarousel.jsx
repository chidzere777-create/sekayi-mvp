import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import ProductCard from './ProductCard.jsx'

export default function FeaturedProductCarousel({
  products,
  onOpen,
  onShare,
  onSellerOpen,
  sellerShopHrefFor,
  onAddToCart,
}) {
  const trackRef = useRef(null)
  const resumeTimerRef = useRef(null)
  const [paused, setPaused] = useState(false)
  const uniqueProducts = [...new Map(products.map((product) => [product.id, product])).values()]

  const move = useCallback((direction) => {
    const track = trackRef.current
    const firstCard = track?.querySelector('.product-card-shell')
    if (!track || !firstCard || track.scrollWidth <= track.clientWidth) return

    const styles = window.getComputedStyle(track)
    const gap = Number.parseFloat(styles.columnGap || styles.gap || '0') || 0
    const step = firstCard.getBoundingClientRect().width + gap
    const maxScroll = track.scrollWidth - track.clientWidth
    const current = track.scrollLeft
    let next

    if (direction > 0) {
      next = current >= maxScroll - 1 ? 0 : Math.min(current + step, maxScroll)
    } else {
      next = current <= 1 ? maxScroll : Math.max(current - step, 0)
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (typeof track.scrollTo === 'function') {
      track.scrollTo({ left: next, behavior: reducedMotion ? 'auto' : 'smooth' })
    } else {
      track.scrollLeft = next
    }
  }, [])

  useEffect(() => {
    if (paused || uniqueProducts.length < 2) return undefined

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') move(1)
    }, 4000)

    return () => window.clearInterval(timer)
  }, [move, paused, uniqueProducts.length])

  useEffect(() => () => window.clearTimeout(resumeTimerRef.current), [])

  const pause = () => {
    window.clearTimeout(resumeTimerRef.current)
    setPaused(true)
  }

  const resume = () => {
    window.clearTimeout(resumeTimerRef.current)
    setPaused(false)
  }

  const resumeAfterTouch = () => {
    window.clearTimeout(resumeTimerRef.current)
    resumeTimerRef.current = window.setTimeout(() => setPaused(false), 1600)
  }

  if (!uniqueProducts.length) return null

  return (
    <div
      className="featured-carousel"
      data-testid="featured-carousel"
      data-autoplay-paused={paused ? 'true' : 'false'}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocusCapture={pause}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) resume()
      }}
      onTouchStart={pause}
      onTouchEnd={resumeAfterTouch}
      onTouchCancel={resume}
    >
      {uniqueProducts.length > 1 && (
        <div className="featured-carousel-controls">
          <button type="button" className="icon-btn" aria-label="Previous featured products" onClick={() => move(-1)}>
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Next featured products" onClick={() => move(1)}>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="featured-track" ref={trackRef} role="region" aria-label="Featured products">
        {uniqueProducts.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            onOpen={onOpen}
            onShare={onShare}
            onSellerOpen={onSellerOpen}
            sellerShopHref={sellerShopHrefFor(product)}
            onAddToCart={onAddToCart}
          />
        ))}
      </div>
    </div>
  )
}
