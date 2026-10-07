import { MapPin, Package } from 'lucide-react'
import { productImageSrc } from '../../api.js'

export const usableImage = (src) =>
  typeof src === 'string' && (src.startsWith('data:image') || src.startsWith('/') || src.startsWith('http')) ? src : ''

export const money = (value) => {
  const n = Number(String(value ?? '').replace(/[^0-9.]/g, ''))
  return `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`
}

export function Thumb({ product, className = '', eager = false }) {
  const src = usableImage(productImageSrc(product))
  return (
    <div className={`thumb ${className}`}>
      {src ? (
        <img src={src} alt={product.name} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      ) : (
        <Package size={34} aria-hidden="true" />
      )}
    </div>
  )
}

export default function ProductCard({ product, onOpen }) {
  return (
    <button type="button" data-testid={`product-card-${product.id}`} className="product-card" onClick={() => onOpen(product)}>
      <Thumb product={product} />
      <div className="card-body">
        <h4 title={product.name}>{product.name}</h4>
        <span className="card-price">{money(product.price)}</span>
        <p className="card-loc">
          <MapPin size={12} aria-hidden="true" />
          <span>{product.seller?.location || product.details || product.location}</span>
        </p>
        {product.seller?.name && <p className="card-seller">{product.seller.name}</p>}
      </div>
    </button>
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
