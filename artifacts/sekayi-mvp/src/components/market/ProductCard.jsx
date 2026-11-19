import { useState } from 'react'
import { Heart, MapPin, Package, Share2, ShoppingCart } from 'lucide-react'
import { productImageSrc } from '../../api.js'

export const usableImage = (src) =>
  typeof src === 'string' && (src.startsWith('data:image') || src.startsWith('/') || src.startsWith('http')) ? src : ''

export const money = (value) => {
  const n = Number(String(value ?? '').replace(/[^0-9.]/g, ''))
  return `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`
}

export function Thumb({ product, className = '', eager = false, showPrice = false }) {
  const src = usableImage(productImageSrc(product))
  return (
    <div className={`thumb ${className}`}>
      {src ? (
        <img src={src} alt={product.name} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      ) : (
        <Package size={34} aria-hidden="true" />
      )}
      {showPrice && (
        <span className="thumb-price" data-testid={`price-badge-${product.id}`}>
          {money(product.price)}
        </span>
      )}
    </div>
  )
}

export default function ProductCard({ product, onOpen, onShare, onSellerOpen, sellerShopHref, onAddToCart }) {
  const [wishlisted, setWishlisted] = useState(false)

  return (
    <article className="product-card-shell">
      <button type="button" data-testid={`product-card-${product.id}`} className="product-card" onClick={() => onOpen(product)}>
        <Thumb product={product} showPrice />
        <div className="card-body">
          <h4 title={product.name}>{product.name}</h4>
          <p className="card-loc">
            <MapPin size={12} aria-hidden="true" />
            <span>{product.seller?.location || product.details || product.location}</span>
          </p>
        </div>
      </button>
      <button
        type="button"
        className={`product-wishlist-button${wishlisted ? ' active' : ''}`}
        aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
        aria-pressed={wishlisted}
        data-testid={`product-card-heart-${product.id}`}
        onClick={(event) => {
          event.stopPropagation()
          setWishlisted((current) => !current)
        }}
      >
        <Heart size={18} fill={wishlisted ? 'currentColor' : 'none'} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {product.seller?.name && sellerShopHref && (
        <a
          className="card-seller-link"
          href={sellerShopHref}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onSellerOpen?.(product.sellerId)
          }}
          aria-label={`View ${product.seller.name} shop`}
        >
          {product.seller.name}
        </a>
      )}
      {onAddToCart && (
        <button
          type="button"
          className="product-add-button"
          data-testid={`product-card-add-${product.id}`}
          onClick={(event) => {
            event.stopPropagation()
            onAddToCart(product)
          }}
        >
          <ShoppingCart size={15} aria-hidden="true" />
          Add to cart
        </button>
      )}
      <button
        type="button"
        className="product-share-button"
        aria-label={`Share ${product.name}`}
        onClick={() => onShare(product)}
      >
        <Share2 size={18} aria-hidden="true" />
      </button>
    </article>
  )
}

export function CardSkeletons({ count = 6 }) {
  return (
    <div className="products" data-testid="loading-products" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }, (_, i) => (
        <div className="product-card skeleton" key={i}>
          <div className="thumb" />
          <div className="card-body">
            <div className="sk-line" />
            <div className="sk-line short" />
          </div>
        </div>
      ))}
    </div>
  )
}
