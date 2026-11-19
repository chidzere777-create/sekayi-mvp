import { MapPin, Share2, Store } from 'lucide-react'

export default function ShopCard({ shop, href, onOpen, onShare }) {
  return (
    <article className="shop-card">
      <div className="shop-card-mark" aria-hidden="true"><Store size={22} /></div>
      <div className="shop-card-content">
        <h4>{shop.name}</h4>
        {shop.product && <p className="shop-card-description">{shop.product}</p>}
        {shop.location && <p className="meta location-meta"><MapPin size={14} /> {shop.location}</p>}
        <p className="shop-card-count">{shop.productCount} product{shop.productCount === 1 ? '' : 's'}</p>
        <div className="shop-card-actions">
          <a className="link-btn" href={href} onClick={(event) => { event.preventDefault(); onOpen(shop.id) }}>
            View Shop
          </a>
          <button type="button" className="icon-btn small" aria-label={`Share ${shop.name}`} onClick={() => onShare(shop)}>
            <Share2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  )
}
