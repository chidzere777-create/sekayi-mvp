import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Heart, Package, Share2, ShoppingCart } from 'lucide-react'
import { productImageSrc } from '../../api.js'
import { money, usableImage } from './ProductCard.jsx'

export default function FeaturedProductCarousel({
  products,
  onOpen,
  onShare,
  onSellerOpen,
  sellerShopHrefFor,
  onAddToCart,
}) {
  const resumeTimerRef = useRef(null)
  const touchStartXRef = useRef(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [wishlisted, setWishlisted] = useState({})
  const uniqueProducts = [...new Map(products.map((product) => [product.id, product])).values()]

  const move = useCallback((direction) => {
    if (uniqueProducts.length < 2) return
    setActiveIndex((current) => (current + direction + uniqueProducts.length) % uniqueProducts.length)
  }, [uniqueProducts.length])

  useEffect(() => {
    if (paused || uniqueProducts.length < 2) return undefined

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') move(1)
    }, 4000)

    return () => window.clearInterval(timer)
  }, [move, paused, uniqueProducts.length])

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, uniqueProducts.length - 1)))
  }, [uniqueProducts.length])

  useEffect(() => {
    const pauseWhileHidden = () => setPaused(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', pauseWhileHidden)
    return () => document.removeEventListener('visibilitychange', pauseWhileHidden)
  }, [])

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

  const handleTouchStart = (event) => {
    touchStartXRef.current = event.touches?.[0]?.clientX ?? null
    pause()
  }

  const handleTouchEnd = (event) => {
    const startX = touchStartXRef.current
    const endX = event.changedTouches?.[0]?.clientX
    if (startX !== null && endX !== undefined) {
      const distance = startX - endX
      if (distance > 40) move(1)
      else if (distance < -40) move(-1)
    }
    touchStartXRef.current = null
    resumeAfterTouch()
  }

  if (!uniqueProducts.length) return null

  return (
    <div
      className="featured-carousel featured-banner-carousel"
      data-testid="featured-carousel"
      data-autoplay-paused={paused ? 'true' : 'false'}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocusCapture={pause}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) resume()
      }}
    >
      <div
        className="featured-banner-viewport"
        role="region"
        aria-label="Featured products"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={resumeAfterTouch}
      >
        <div
          className="featured-banner-track"
          data-testid="featured-banner-track"
          style={{ transform: `translate3d(-${activeIndex * 100}%, 0, 0)` }}
        >
          {uniqueProducts.map((product, index) => {
            const image = usableImage(productImageSrc(product))
            const isWishlisted = Boolean(wishlisted[product.id])

            return (
              <article
                className="featured-banner-slide"
                key={product.id}
                data-testid={`product-card-${product.id}`}
                aria-hidden={index !== activeIndex}
                inert={index !== activeIndex}
                onClick={(event) => {
                  if (!event.target.closest('button')) onOpen(product)
                }}
              >
                <div className="featured-banner-media">
                  {image ? (
                    <img src={image} alt={product.name} loading={index === 0 ? 'eager' : 'lazy'} decoding="async" />
                  ) : (
                    <Package className="featured-banner-placeholder" size={38} aria-hidden="true" />
                  )}
                  <div className="featured-banner-media-actions">
                    <button
                      type="button"
                      className="featured-banner-icon"
                      aria-label={`Share ${product.name}`}
                      onClick={() => onShare(product)}
                    >
                      <Share2 size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={`featured-banner-icon wishlist${isWishlisted ? ' active' : ''}`}
                      aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                      aria-pressed={isWishlisted}
                      data-testid={`product-card-heart-${product.id}`}
                      onClick={() => setWishlisted((current) => ({ ...current, [product.id]: !current[product.id] }))}
                    >
                      <Heart size={16} fill={isWishlisted ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="featured-banner-copy">
                  <span className="featured-banner-eyebrow">Featured for you</span>
                  <h4 title={product.name}>{product.name}</h4>
                  <strong className="featured-banner-price">{money(product.price)}</strong>
                  {product.seller?.name && (
                    <button
                      type="button"
                      className="featured-banner-seller"
                      onClick={() => onSellerOpen?.(product.sellerId)}
                      aria-label={`View ${product.seller.name} shop`}
                    >
                      {product.seller.name}
                    </button>
                  )}
                  <div className="featured-banner-actions">
                    <button
                      type="button"
                      className="featured-banner-view"
                      data-testid={`featured-view-${product.id}`}
                      onClick={() => onOpen(product)}
                    >
                      View Product <ArrowRight size={14} aria-hidden="true" />
                    </button>
                    {onAddToCart && (
                      <button
                        type="button"
                        className="featured-banner-cart"
                        data-testid={`product-card-add-${product.id}`}
                        aria-label={`Add ${product.name} to cart`}
                        onClick={() => onAddToCart(product)}
                      >
                        <ShoppingCart size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </div>
      {uniqueProducts.length > 1 && (
        <div className="featured-banner-indicators" role="group" aria-label="Featured product position">
          {uniqueProducts.map((product, index) => (
            <button
              type="button"
              key={product.id}
              className={index === activeIndex ? 'active' : ''}
              aria-label={`Show featured product ${index + 1} of ${uniqueProducts.length}`}
              aria-pressed={index === activeIndex}
              onClick={() => setActiveIndex(index)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
