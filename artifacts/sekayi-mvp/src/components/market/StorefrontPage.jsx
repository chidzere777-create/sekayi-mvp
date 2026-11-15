import { ArrowLeft, ChevronLeft, ChevronRight, MapPin, MessageCircle, Package, Share2, Store } from 'lucide-react'
import ProductCard from './ProductCard.jsx'

export default function StorefrontPage({
  shop,
  loading,
  error,
  products,
  productsError,
  productsLoading,
  total,
  page,
  pageSize,
  onBack,
  onRetry,
  onContact,
  onShareShop,
  onOpenProduct,
  onShareProduct,
  onOpenShop,
  shopHrefForId,
  onPageChange,
}) {
  const totalPages = Math.ceil(total / pageSize)

  return (
    <section className="storefront-page">
      <button type="button" className="link-btn storefront-back" onClick={onBack}>
        <ArrowLeft size={16} /> Back to marketplace
      </button>

      {loading ? (
        <div className="state-box" role="status"><Store size={30} /><h4>Loading shop…</h4></div>
      ) : error ? (
        <div className="state-box" role="alert">
          <Store size={30} />
          <h4>{error === 'Seller not found' ? 'Shop not found' : 'Could not load shop'}</h4>
          <p>{error === 'Seller not found' ? 'This seller storefront is unavailable.' : error}</p>
          {error !== 'Seller not found' && <button type="button" className="btn primary" onClick={onRetry}>Try again</button>}
        </div>
      ) : shop ? (
        <>
          <header className="storefront-header">
            <div className="storefront-mark" aria-hidden="true"><Store size={34} /></div>
            <div className="storefront-info">
              <p className="storefront-eyebrow">Sekayi storefront</p>
              <h1>{shop.name}</h1>
              {shop.location && <p className="meta"><MapPin size={15} /> {shop.location}</p>}
              {shop.product && <p className="storefront-description">{shop.product}</p>}
              <p className="storefront-count">{total} product{total === 1 ? '' : 's'} listed</p>
            </div>
            <div className="storefront-actions">
              <button type="button" className="btn primary" onClick={onContact}><MessageCircle size={17} /> Contact seller</button>
              <button type="button" className="btn" onClick={onShareShop}><Share2 size={17} /> Share shop</button>
            </div>
          </header>

          <section className="storefront-products" aria-labelledby="storefront-products-title">
            <div className="section-title">
              <h2 id="storefront-products-title">Products</h2>
            </div>
            {productsLoading ? (
              <div className="state-box" role="status"><Package size={30} /><h4>Loading products…</h4></div>
            ) : productsError ? (
              <div className="state-box" role="alert">
                <h4>Could not load products</h4>
                <p>{productsError}</p>
                <button type="button" className="btn primary" onClick={onRetry}>Try again</button>
              </div>
            ) : products.length === 0 ? (
              <div className="state-box"><Package size={30} /><h4>This shop has no products yet</h4><p>Check back later for new listings.</p></div>
            ) : (
              <>
                <div className="products">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpen={onOpenProduct}
                      onShare={onShareProduct}
                      onSellerOpen={onOpenShop}
                      sellerShopHref={shopHrefForId(product.sellerId)}
                    />
                  ))}
                </div>
                {totalPages > 1 && (
                  <div className="pager">
                    <button type="button" className="btn" disabled={page === 0} onClick={() => onPageChange(page - 1)}>
                      <ChevronLeft size={16} /> Previous
                    </button>
                    <span>Page {page + 1} of {totalPages}</span>
                    <button type="button" className="btn" disabled={page + 1 >= totalPages} onClick={() => onPageChange(page + 1)}>
                      Next <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      ) : null}
    </section>
  )
}
