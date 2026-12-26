import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './App.css'
import { getHomeHref, getMarketHref, getWorkersHref } from './appRouting.js'
import { cartItemsFromResponse, marketplaceApi, productImageSrc } from './api.js'
import {
  clearCheckoutAttempt,
  getOrCreateCheckoutAttempt,
  shouldClearCartAfterOrder,
} from './checkoutAttempt.js'
import { buildOrderHandoffs, normalizeWhatsapp } from './orderHandoff.js'
import useRiders from './useRiders.js'
import { trackEvent } from './analytics.js'
import Modal from './components/market/Modal.jsx'
import ProductCard, { CardSkeletons, Thumb, money, usableImage } from './components/market/ProductCard.jsx'
import FeaturedProductCarousel from './components/market/FeaturedProductCarousel.jsx'
import ShopCard from './components/market/ShopCard.jsx'
import StorefrontPage from './components/market/StorefrontPage.jsx'
import WelcomeSplash, { shouldShowWelcomeSplash } from './components/market/WelcomeSplash.jsx'
import {
  Baby, Bike, BookOpen, Boxes, ChevronLeft, ChevronRight, Download, HardHat, Home, LayoutGrid, Menu, MapPin, MessageCircle,
  Moon, Package, Pencil, Plus, Search, Shirt, ShoppingBasket, ShoppingCart, Smartphone, Sofa, Sparkles, Store,
  Share2, Sun, Trash2, Trees, User, UtensilsCrossed, X, ZoomIn, ZoomOut, ArrowLeft, Briefcase,
} from 'lucide-react'

const PAGE_SIZE = 20
const SEARCH_PREVIEW_LIMIT = 8
const FEATURED_PRODUCT_COUNT = 6
export const CATEGORIES = [
  ['All', 'All Products', LayoutGrid],
  ['Groceries', 'Groceries', ShoppingBasket],
  ['Food', 'Food', UtensilsCrossed],
  ['Electronics', 'Electronics', Smartphone],
  ['Fashion', 'Fashion', Shirt],
  ['Home', 'Home', Sofa],
  ['Beauty & Personal Care', 'Beauty & Personal Care', Sparkles],
  ['Garden & Outdoor', 'Garden & Outdoor', Trees],
  ['Baby & Kids', 'Baby & Kids', Baby],
  ['Books & Stationery', 'Books & Stationery', BookOpen],
  ['Other', 'Other', Boxes],
]
const EMPTY_PRODUCT = { name: '', price: '', category: '', description: '', location: '', image: '', images: [] }
const EMPTY_RIDER = { name: '', whatsapp: '', location: '', vehicle: '' }
const EMPTY_PERSON = { name: '', whatsapp: '', location: '' }
const MARKET_METADATA = {
  title: 'SekayiMarket | Shop Local, Support Local',
  canonical: 'https://sekayi.co.zw/market',
  metas: {
    'og:title': 'SekayiMarket | Shop Local, Support Local',
    'og:description': "Discover products from Zimbabwean sellers on SekayiMarket.",
    'og:url': 'https://sekayi.co.zw/market',
    'og:image': 'https://sekayi.co.zw/sekayi-logo.png',
    'og:image:alt': 'SekayiMarket',
    'twitter:title': 'SekayiMarket | Shop Local, Support Local',
    'twitter:description': "Discover products from Zimbabwean sellers on SekayiMarket.",
    'twitter:image': 'https://sekayi.co.zw/sekayi-logo.png',
  },
}

const productShareUrl = (productId) => {
  const url = new URL(getMarketHref(import.meta.env.BASE_URL), window.location.origin)
  url.searchParams.set('product', String(productId))
  return url.toString()
}

const productIdFromLocation = () => {
  const rawId = new URL(window.location.href).searchParams.get('product')
  if (!rawId || !/^[1-9]\d*$/.test(rawId)) return null
  const id = Number(rawId)
  return Number.isSafeInteger(id) ? id : null
}

const sellerShopUrl = (sellerId) => {
  const url = new URL(getMarketHref(import.meta.env.BASE_URL), window.location.origin)
  url.searchParams.set('shop', String(sellerId))
  return url.toString()
}

const shopIdFromLocation = () => {
  if (productIdFromLocation()) return null
  return new URL(window.location.href).searchParams.get('shop')
}

const validShopId = (value) => {
  if (!value || !/^[1-9]\d*$/.test(String(value))) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

const readStoredJson = (key, fallback) => {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

const whatsappDigits = (value) => {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.startsWith('0') ? `263${digits.slice(1)}` : digits
}

const isValidBuyerId = (value) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id >= 1 && id <= 2147483647
}

const initialTheme = () => {
  try {
    const stored = localStorage.getItem('sekayiTheme')
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // ignore
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Unable to read a photo.'))
    reader.readAsDataURL(file)
  })

function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

function StateBox({ icon: Icon = Package, title, text, action, onAction }) {
  return (
    <div className="state-box">
      <Icon size={30} aria-hidden="true" />
      <h4>{title}</h4>
      {text && <p>{text}</p>}
      {action && (
        <button type="button" className="btn primary" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  )
}

function App() {
  const [theme, setTheme] = useState(initialTheme)
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(shouldShowWelcomeSplash)
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [viewAll, setViewAll] = useState(false)
  const [page, setPage] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)

  const [popular, setPopular] = useState([])
  const [featuredProducts, setFeaturedProducts] = useState([])
  const [popularLoading, setPopularLoading] = useState(true)
  const [popularError, setPopularError] = useState('')
  const [recentProducts, setRecentProducts] = useState([])
  const [recentLoading, setRecentLoading] = useState(true)
  const [recentError, setRecentError] = useState('')
  const [allCategoriesOpen, setAllCategoriesOpen] = useState(false)
  const [catItems, setCatItems] = useState([])
  const [catTotal, setCatTotal] = useState(0)
  const [catLoading, setCatLoading] = useState(false)
  const [catError, setCatError] = useState('')

  const [selectedProduct, setSelectedProduct] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0)
  const [shareTarget, setShareTarget] = useState(null)
  const [shareCopied, setShareCopied] = useState(false)
  const [shareError, setShareError] = useState('')
  const [shopRouteId, setShopRouteId] = useState(shopIdFromLocation)
  const [shop, setShop] = useState(null)
  const [shopLoading, setShopLoading] = useState(false)
  const [shopError, setShopError] = useState('')
  const [shopProducts, setShopProducts] = useState([])
  const [shopProductsLoading, setShopProductsLoading] = useState(false)
  const [shopProductsError, setShopProductsError] = useState('')
  const [shopProductsTotal, setShopProductsTotal] = useState(0)
  const [shopPage, setShopPage] = useState(0)
  const [shopReload, setShopReload] = useState(0)
  const [exploreShops, setExploreShops] = useState([])
  const [exploreShopsTotal, setExploreShopsTotal] = useState(0)
  const [exploreShopsLoading, setExploreShopsLoading] = useState(false)
  const [exploreShopsError, setExploreShopsError] = useState('')
  const [showAllShops, setShowAllShops] = useState(false)
  const [exploreShopsPage, setExploreShopsPage] = useState(0)
  const originalMetadataRef = useRef(null)

  const [showSellerForm, setShowSellerForm] = useState(false)
  const [showSellerDashboard, setShowSellerDashboard] = useState(false)
  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProductId, setEditingProductId] = useState(null)
  const [showCart, setShowCart] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
  const [showRiderForm, setShowRiderForm] = useState(false)
  const [showRiderList, setShowRiderList] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [apiError, setApiError] = useState('')

  const [viewingImage, setViewingImage] = useState(null)
  const [imageZoom, setImageZoom] = useState(1)
  const [editingRiderId, setEditingRiderId] = useState(null)
  const [registeringRider, setRegisteringRider] = useState(false)
  const [buyerSessionLoading, setBuyerSessionLoading] = useState(true)
  const [buyerSessionError, setBuyerSessionError] = useState(false)

  const riderDirectory = useRiders(showRiderForm || showRiderList)
  const { riders } = riderDirectory
  const [riderForm, setRiderForm] = useState(EMPTY_RIDER)
  const [buyer, setBuyer] = useState(null)
  const [editingBuyer, setEditingBuyer] = useState(false)
  const [buyerForm, setBuyerForm] = useState(EMPTY_PERSON)
  const [cart, setCart] = useState([])
  const [cartId, setCartId] = useState(null)
  const [orderHandoff, setOrderHandoff] = useState(null)
  const [seller, setSeller] = useState(() => readStoredJson('sekayiSeller', null))
  const [sellerOrderCount, setSellerOrderCount] = useState(0)
  const [sellerProducts, setSellerProducts] = useState([])
  const [sellerProductsLoading, setSellerProductsLoading] = useState(false)
  const [sellerProductsError, setSellerProductsError] = useState('')
  const [sellerReload, setSellerReload] = useState(0)
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT)
  const [productFormError, setProductFormError] = useState('')
  const [productBusy, setProductBusy] = useState('')
  const [editLoadingId, setEditLoadingId] = useState(null)
  const [sellerForm, setSellerForm] = useState(EMPTY_PERSON)
  const [sellerBusy, setSellerBusy] = useState(false)
  const [editingSeller, setEditingSeller] = useState(false)
  const [sellerEditForm, setSellerEditForm] = useState({ ...EMPTY_PERSON, product: '' })
  const [sellerRecoveryCode, setSellerRecoveryCode] = useState('')
  const [sellerRecoveryInput, setSellerRecoveryInput] = useState('')
  const [sellerRecoveryBusy, setSellerRecoveryBusy] = useState(false)
  const [buyerBusy, setBuyerBusy] = useState(false)
  const [buyerRecoveryCode, setBuyerRecoveryCode] = useState('')
  const [buyerRecoveryInput, setBuyerRecoveryInput] = useState('')
  const [buyerRecoveryBusy, setBuyerRecoveryBusy] = useState(false)
  const [orderBusy, setOrderBusy] = useState(false)

  const searchRef = useRef('')
  const searchInputRef = useRef(null)
  const categoryScrollerRef = useRef(null)
  const productListingRef = useRef(null)
  const shouldScrollToListingRef = useRef(false)
  const detailRequestRef = useRef(0)
  const orderInFlightRef = useRef(false)
  const cartRef = useRef(cart)
  const cartIdRef = useRef(cartId)
  cartRef.current = cart
  cartIdRef.current = cartId
  searchRef.current = search.trim()
  const browsing = viewAll || category !== 'All'
  const catalogueResultsActive = browsing || Boolean(debouncedSearch)
  const compactSearchActive = search.trim() !== '' && !viewAll && category === 'All'
  const searchPreviewItems = [...new Map(catItems.map((product) => [product.id, product])).values()]
    .slice(0, SEARCH_PREVIEW_LIMIT)
  const searchPreviewTotal = Math.max(catTotal, searchPreviewItems.length)

  useEffect(() => {
    if (headerSearchOpen) searchInputRef.current?.focus()
  }, [headerSearchOpen])

  useEffect(() => {
    if (shopRouteId !== null) {
      setRecentLoading(false)
      return undefined
    }
    const controller = new AbortController()
    setRecentLoading(true)
    setRecentError('')
    marketplaceApi
      .listProductsPage({ limit: PAGE_SIZE }, controller.signal)
      .then((result) => setRecentProducts(result.items))
      .catch((error) => {
        if (error.name !== 'AbortError') setRecentError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecentLoading(false)
      })
    return () => controller.abort()
  }, [reloadKey, shopRouteId])

  // theme
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('sekayiTheme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => setPage(0), [debouncedSearch])

  // homepage popular sample
  useEffect(() => {
    if (shopRouteId !== null) {
      setPopularLoading(false)
      return undefined
    }
    const ctrl = new AbortController()
    setPopularLoading(true)
    setPopularError('')
    marketplaceApi
      .listProductsPage({ popular: true, limit: PAGE_SIZE + FEATURED_PRODUCT_COUNT }, ctrl.signal)
      .then((res) => {
        const items = res.items
        const featuredCount = Math.min(FEATURED_PRODUCT_COUNT, Math.ceil(items.length / 2))
        setFeaturedProducts(items.slice(0, featuredCount))
        setPopular(items.slice(featuredCount, featuredCount + PAGE_SIZE))
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setPopularError(error.message)
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setPopularLoading(false)
      })
    return () => ctrl.abort()
  }, [reloadKey, shopRouteId])

  // full catalogue, server-side
  useEffect(() => {
    if (shopRouteId !== null) {
      setCatLoading(false)
      return undefined
    }
    if (!catalogueResultsActive) return undefined
    if (searchRef.current !== debouncedSearch) return undefined
    const ctrl = new AbortController()
    setCatLoading(true)
    setCatError('')
    const compactSearchRequest = Boolean(debouncedSearch) && !browsing
    marketplaceApi
      .listProductsPage(
        {
          search: debouncedSearch || undefined,
          category,
          limit: compactSearchRequest ? SEARCH_PREVIEW_LIMIT : PAGE_SIZE,
          offset: compactSearchRequest ? 0 : page * PAGE_SIZE,
        },
        ctrl.signal,
      )
      .then((res) => {
        setCatItems(res.items)
        setCatTotal(res.total)
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setCatError(error.message)
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setCatLoading(false)
      })
    return () => ctrl.abort()
  }, [browsing, catalogueResultsActive, debouncedSearch, category, page, reloadKey, shopRouteId])

  useEffect(() => {
    if (!viewAll || !shouldScrollToListingRef.current) return
    shouldScrollToListingRef.current = false
    productListingRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [viewAll])

  useEffect(() => {
    if (shopRouteId !== null) {
      setExploreShopsLoading(false)
      return undefined
    }
    const controller = new AbortController()
    const limit = showAllShops ? 12 : 6
    setExploreShopsLoading(true)
    setExploreShopsError('')
    marketplaceApi
      .listSellersPage({ limit, offset: showAllShops ? exploreShopsPage * limit : 0 }, controller.signal)
      .then((result) => {
        setExploreShops(result.items)
        setExploreShopsTotal(result.total)
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setExploreShopsError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setExploreShopsLoading(false)
      })
    return () => controller.abort()
  }, [showAllShops, exploreShopsPage, reloadKey, shopRouteId])

  useEffect(() => {
    if (shopRouteId === null) {
      setShop(null)
      setShopError('')
      setShopLoading(false)
      return undefined
    }
    const id = validShopId(shopRouteId)
    if (!id) {
      setShop(null)
      setShopError('Seller not found')
      setShopLoading(false)
      return undefined
    }
    let active = true
    setShop(null)
    setShopError('')
    setShopLoading(true)
    marketplaceApi
      .getPublicShop(id)
      .then((result) => { if (active) setShop(result) })
      .catch((error) => {
        if (!active) return
        setShopError(error.status === 404 ? 'Seller not found' : error.message)
      })
      .finally(() => { if (active) setShopLoading(false) })
    return () => { active = false }
  }, [shopRouteId, shopReload])

  useEffect(() => {
    const id = validShopId(shopRouteId)
    if (!id) {
      setShopProducts([])
      setShopProductsTotal(0)
      setShopProductsError('')
      setShopProductsLoading(false)
      return undefined
    }
    let active = true
    setShopProductsLoading(true)
    setShopProductsError('')
    marketplaceApi
      .listProductsPage({ sellerId: id, limit: PAGE_SIZE, offset: shopPage * PAGE_SIZE })
      .then((result) => {
        if (!active) return
        setShopProducts(result.items)
        setShopProductsTotal(result.total)
      })
      .catch((error) => { if (active) setShopProductsError(error.message) })
      .finally(() => { if (active) setShopProductsLoading(false) })
    return () => { active = false }
  }, [shopRouteId, shopPage, shopReload])

  useEffect(() => {
    const syncShopRoute = () => {
      setShopRouteId(shopIdFromLocation())
      setShopPage(0)
    }
    window.addEventListener('popstate', syncShopRoute)
    return () => window.removeEventListener('popstate', syncShopRoute)
  }, [])

  // cart
  useEffect(() => {
    if (!buyer?.id) {
      setCart([])
      setCartId(null)
      return
    }
    marketplaceApi
      .getCart(buyer.id)
      .then((nextCart) => {
        setCart(cartItemsFromResponse(nextCart))
        setCartId(nextCart.id)
      })
      .catch((error) => {
        if (error.status === 401 || error.status === 403 || error.status === 404) {
          localStorage.removeItem('sekayiBuyer')
          setBuyer(null)
          setCart([])
          setCartId(null)
          return
        }
        setApiError(error.message)
      })
  }, [buyer?.id])

  // saved buyer session (restored from HttpOnly ownership cookie via /buyers/me)
  useEffect(() => {
    let active = true
    const hadStoredBuyer = Boolean(readStoredJson('sekayiBuyer', null)?.id)
    marketplaceApi
      .getMyBuyer()
      .then((savedBuyer) => {
        if (!active) return
        if (!isValidBuyerId(savedBuyer?.id)) {
          localStorage.removeItem('sekayiBuyer')
          setBuyer(null)
          return
        }
        setBuyer(savedBuyer)
        setBuyerSessionError(false)
        localStorage.setItem('sekayiBuyer', JSON.stringify(savedBuyer))
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401 || error.status === 403 || error.status === 404) {
          localStorage.removeItem('sekayiBuyer')
          setBuyer(null)
          setBuyerSessionError(false)
        } else if (hadStoredBuyer) {
          setApiError(error.message)
          setBuyerSessionError(true)
        }
      })
      .finally(() => {
        if (active) setBuyerSessionLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const [sellerSessionError, setSellerSessionError] = useState('')
  const [sellerCheckKey, setSellerCheckKey] = useState(0)
  useEffect(() => {
    let active = true
    const hadStoredSeller = Boolean(readStoredJson('sekayiSeller', null)?.id)
    setSellerSessionError('')
    marketplaceApi
      .getMySeller()
      .then((saved) => {
        if (!active) return
        const id = Number(saved?.id)
        if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
          localStorage.removeItem('sekayiSeller')
          setSeller(null)
          return
        }
        setSeller(saved)
        localStorage.setItem('sekayiSeller', JSON.stringify(saved))
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401 || error.status === 403 || error.status === 404 || error.status === 400) {
          localStorage.removeItem('sekayiSeller')
          setSeller(null)
        } else if (hadStoredSeller) {
          setSellerSessionError('Could not verify your seller account. Check your connection and retry.')
        }
      })
    return () => {
      active = false
    }
  }, [sellerCheckKey])

  useEffect(() => {
    if (!seller?.id) return
    marketplaceApi
      .getSellerOrderCount(seller.id)
      .then((result) => setSellerOrderCount(result.count))
      .catch((error) => setApiError(error.message))
  }, [seller?.id])

  // seller's own products (separate from homepage sample)
  useEffect(() => {
    if (!showSellerDashboard || !seller?.id) return
    let active = true
    setSellerProductsLoading(true)
    setSellerProductsError('')
    marketplaceApi
      .listProducts({ sellerId: seller.id })
      .then((items) => active && setSellerProducts(items))
      .catch((error) => active && setSellerProductsError(error.message))
      .finally(() => active && setSellerProductsLoading(false))
    return () => {
      active = false
    }
  }, [showSellerDashboard, seller?.id, sellerReload])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (document.querySelector('.image-viewer')) {
          event.preventDefault()
          event.stopImmediatePropagation()
          setViewingImage(null)
          setImageZoom(1)
          return
        }
        setShowMenu(false)
        setViewingImage(null)
        setImageZoom(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const refreshCatalogue = () => setReloadKey((k) => k + 1)

  const openProduct = useCallback((product) => {
    const requestId = ++detailRequestRef.current
    setSelectedPhotoIndex(0)
    setSelectedProduct(product)
    setDetailError('')
    setDetailLoading(true)
    marketplaceApi
      .getProduct(product.id)
      .then((full) => {
        if (requestId === detailRequestRef.current) setSelectedProduct((cur) => (cur && cur.id === full.id ? full : cur))
      })
      .catch((error) => { if (requestId === detailRequestRef.current) setDetailError(error.message) })
      .finally(() => { if (requestId === detailRequestRef.current) setDetailLoading(false) })
  }, [])

  useEffect(() => {
    const readProductFromLocation = () => {
      const productId = productIdFromLocation()
      if (productId) {
        openProduct({ id: productId })
      } else {
        detailRequestRef.current += 1
        setSelectedProduct(null)
        setDetailLoading(false)
        setDetailError('')
      }
    }
    readProductFromLocation()
    window.addEventListener('popstate', readProductFromLocation)
    return () => window.removeEventListener('popstate', readProductFromLocation)
  }, [openProduct])

  useEffect(() => {
    const canonical = document.querySelector('link[rel="canonical"]')
    if (!originalMetadataRef.current) {
      originalMetadataRef.current = {
        title: document.title,
        canonical: canonical?.getAttribute('href') || '',
        metas: Object.fromEntries([
          'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt',
          'twitter:title', 'twitter:description', 'twitter:image',
        ].map((key) => [key, document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content') || ''])),
      }
    }

    const isShopPage = !selectedProduct && Boolean(shopRouteId && shop)
    if (!selectedProduct && !isShopPage) {
      document.title = MARKET_METADATA.title
      if (canonical) canonical.setAttribute('href', MARKET_METADATA.canonical)
      for (const [key, value] of Object.entries(MARKET_METADATA.metas)) {
        const meta = document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)
        if (meta) meta.setAttribute('content', value)
      }
      return
    }

    const title = isShopPage ? `${shop.name} | Sekayi` : `${selectedProduct.name || 'Product'} | Sekayi`
    const description = isShopPage
      ? `${shop.product || `Browse products from ${shop.name}`} on Sekayi, Zimbabwe's local marketplace.`
      : `Discover ${selectedProduct.name || 'this product'} for ${money(selectedProduct.price)} on Sekayi, Zimbabwe's local marketplace.`
    const url = isShopPage ? sellerShopUrl(shop.id) : productShareUrl(selectedProduct.id)
    const image = isShopPage
      ? new URL(`${import.meta.env.BASE_URL}sekayi-logo.png`, window.location.origin).toString()
      : new URL(`/api/products/${selectedProduct.id}/image`, window.location.origin).toString()
    document.title = title
    if (canonical) canonical.setAttribute('href', url)
    const values = {
      'og:title': title,
      'og:description': description,
      'og:url': url,
      'og:image': image,
      'og:image:alt': isShopPage ? `${shop.name} on Sekayi` : selectedProduct.name || 'Product on Sekayi',
      'twitter:title': title,
      'twitter:description': description,
      'twitter:image': image,
    }
    for (const [key, value] of Object.entries(values)) {
      const meta = document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)
      if (meta) meta.setAttribute('content', value)
    }
  }, [selectedProduct, shopRouteId, shop])

  useEffect(() => () => {
    const defaults = originalMetadataRef.current
    if (!defaults) return
    document.title = defaults.title
    const canonical = document.querySelector('link[rel="canonical"]')
    if (canonical && defaults.canonical) canonical.setAttribute('href', defaults.canonical)
    for (const [key, value] of Object.entries(defaults.metas)) {
      const meta = document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)
      if (meta && value) meta.setAttribute('content', value)
    }
  }, [])

  const viewProduct = (product) => {
    trackEvent('product_viewed', { category: product.category })
    if (productIdFromLocation() !== Number(product.id)) {
      const url = new URL(productShareUrl(product.id))
      const activeShopId = validShopId(shopRouteId)
      if (activeShopId) url.searchParams.set('shop', String(activeShopId))
      window.history.pushState({ sekayiProductId: product.id }, '', `${url.pathname}${url.search}${url.hash}`)
    }
    openProduct(product)
  }

  const closeProduct = useCallback(() => {
    detailRequestRef.current += 1
    setSelectedProduct(null)
    if (productIdFromLocation()) {
      const url = new URL(window.location.href)
      url.searchParams.delete('product')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }, [])

  const beginProductShare = (product) => {
    setShareTarget({ kind: 'product', value: product })
    setShareCopied(false)
    setShareError('')
  }

  const beginShopShare = (shopToShare) => {
    setShareTarget({ kind: 'shop', value: shopToShare })
    setShareCopied(false)
    setShareError('')
  }

  const shareTargetUrl = (target) =>
    target.kind === 'shop' ? sellerShopUrl(target.value.id) : productShareUrl(target.value.id)

  const shareMessage = (target) => {
    if (target.kind === 'shop') {
      const location = target.value.location ? ` · ${target.value.location}` : ''
      return `${target.value.name}${location} on Sekayi\n${shareTargetUrl(target)}`
    }
    return `${target.value.name} — ${money(target.value.price)} on Sekayi\n${shareTargetUrl(target)}`
  }

  const shareWithDevice = async () => {
    if (!shareTarget || typeof navigator.share !== 'function') {
      setShareError('Device sharing is unavailable in this browser. Use WhatsApp or copy the link.')
      return
    }
    const { kind, value } = shareTarget
    const data = {
      title: `${value.name} | Sekayi`,
      text: kind === 'shop'
        ? `${value.name}${value.location ? ` · ${value.location}` : ''} on Sekayi`
        : `${value.name} — ${money(value.price)} on Sekayi`,
      url: shareTargetUrl(shareTarget),
    }
    try {
      if (kind === 'product' && typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
        try {
          const imageSource = value.imageUrl
            ? productImageSrc(value)
            : usableImage(value.image) ? value.image : ''
          if (imageSource) {
            const response = await fetch(imageSource)
            if (response.ok) {
              const blob = await response.blob()
              if (blob.type.startsWith('image/')) {
                const file = new File([blob], `sekayi-product-${value.id}`, { type: blob.type })
                if (navigator.canShare({ files: [file] })) data.files = [file]
              }
            }
          }
        } catch {
          // Sharing the product link and text remains available if image sharing is not.
        }
      }
      await navigator.share(data)
      setShareError('')
    } catch (error) {
      if (error?.name !== 'AbortError') {
        setShareError('Unable to open device sharing. You can still use WhatsApp or copy the link.')
      }
    }
  }

  const copyShareLink = async () => {
    if (!shareTarget) return
    const url = shareTargetUrl(shareTarget)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      } else {
        const field = document.createElement('textarea')
        field.value = url
        field.setAttribute('readonly', '')
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.appendChild(field)
        field.select()
        const copied = document.execCommand?.('copy')
        field.remove()
        if (!copied) throw new Error('Copy is unavailable')
      }
      setShareCopied(true)
      setShareError('')
    } catch {
      setShareCopied(false)
      setShareError(`Copy is unavailable here. Select and copy the ${shareTarget.kind} link below.`)
    }
  }

  const openShop = (sellerId) => {
    const id = validShopId(sellerId)
    if (!id) return
    const url = new URL(sellerShopUrl(id))
    window.history.pushState({ sekayiShopId: id }, '', `${url.pathname}${url.search}${url.hash}`)
    detailRequestRef.current += 1
    setSelectedProduct(null)
    setDetailLoading(false)
    setDetailError('')
    setShareTarget(null)
    setShopRouteId(String(id))
    setShopPage(0)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const contactShop = () => {
    const digits = normalizeWhatsapp(shop?.whatsapp)
    if (!digits) return alert('This seller has no valid WhatsApp number.')
    const message = `Hello, I found your shop on Sekayi. I would like to ask about your products.`
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, '_blank')
  }

  const openImage = (image) => {
    setImageZoom(1)
    setViewingImage(image)
  }
  const closeImage = () => {
    setViewingImage(null)
    setImageZoom(1)
  }

  const startRiderEdit = (rider) => {
    setRiderForm({ name: rider.name, whatsapp: rider.whatsapp, location: rider.location, vehicle: rider.vehicle })
    setEditingRiderId(rider.id)
    setShowRiderList(false)
    setShowRiderForm(true)
  }
  const removeRider = async (rider) => {
    if (!window.confirm(`Remove ${rider.name} from the rider list?`)) return
    if (await riderDirectory.remove(rider)) alert('Rider removed.')
  }
  const contactRider = (rider) => {
    const message = 'Hello, I found you on Sekayi. I would like to arrange a delivery.'
    const phoneNumber = whatsappDigits(rider.whatsapp)
    if (!phoneNumber) {
      alert('This rider has no valid WhatsApp number.')
      return
    }
    window.open(`https://wa.me/${phoneNumber}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
    trackEvent('rider_contact_clicked')
  }
  const newRider = () => {
    setRegisteringRider(true)
    setRiderForm(EMPTY_RIDER)
    setEditingRiderId(null)
    setShowRiderList(false)
    setShowRiderForm(true)
  }

  const resetProductForm = () => {
    setProductForm(EMPTY_PRODUCT)
    setEditingProductId(null)
    setProductFormError('')
    setProductBusy('')
  }
  const closeProductForm = useCallback(() => {
    setShowProductForm(false)
    setProductForm(EMPTY_PRODUCT)
    setEditingProductId(null)
    setProductFormError('')
    setProductBusy('')
  }, [])
  const openAddProduct = () => {
    resetProductForm()
    setShowProductForm(true)
  }
  const openEditProduct = async (product) => {
    if (editLoadingId) return
    setEditLoadingId(product.id)
    try {
      const full = await marketplaceApi.getProduct(product.id)
      const images = full.images?.length ? full.images : usableImage(full.image) ? [full.image] : []
      setProductForm({
        name: full.name,
        price: String(full.price ?? ''),
        category: full.category,
        description: full.description || '',
        location: full.details || full.location || '',
        image: full.image || '',
        images,
      })
      setEditingProductId(full.id)
      setProductFormError('')
      setShowProductForm(true)
    } catch (error) {
      alert(error.message)
    } finally {
      setEditLoadingId(null)
    }
  }

  const onPickPhotos = async (event) => {
    const input = event.currentTarget
    const files = Array.from(input.files || [])
    input.value = ''
    if (files.length === 0) return
    setProductFormError('')
    const room = 3 - (productForm.images?.length || 0)
    if (room <= 0) return setProductFormError('You can add up to 3 photos. Remove one to add another.')
    const selected = files.slice(0, room)
    if (files.length > room) setProductFormError(`Only ${room} more photo${room === 1 ? '' : 's'} can be added.`)
    if (selected.some((file) => !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'].includes(file.type))) {
      return setProductFormError('Choose JPEG, PNG, WebP, GIF, AVIF or BMP photos.')
    }
    if (selected.some((file) => file.size > 2 * 1024 * 1024)) {
      return setProductFormError('Each product photo must be 2 MB or smaller.')
    }
    setProductBusy('reading')
    try {
      const added = await Promise.all(selected.map(readFile))
      setProductForm((cur) => {
        const images = [...(cur.images || []), ...added].slice(0, 3)
        return { ...cur, images, image: images[0] || '' }
      })
    } catch (error) {
      setProductFormError(error.message)
    } finally {
      setProductBusy('')
    }
  }

  const submitProduct = async () => {
    if (productBusy) return
    setProductFormError('')
    const f = productForm
    if (!f.name.trim() || !String(f.price).trim() || !f.category || !f.description.trim() || !f.location.trim()) {
      return setProductFormError('Please complete all fields.')
    }
    const priceText = String(f.price).trim().replace(/^\$\s*/, '')
    if (!/^\d+(?:\.\d{1,2})?$/.test(priceText)) return setProductFormError('Enter a valid price with up to two decimal places.')
    const price = Number(priceText)
    if (!Number.isFinite(price) || price <= 0) return setProductFormError('Enter a valid price greater than zero.')
    if (!editingProductId && !seller?.id) {
      alert('Please register as a seller before publishing a product.')
      closeProductForm()
      setShowSellerForm(true)
      return
    }
    const images = f.images?.slice(0, 3) || []
    const productData = {
      name: f.name.trim(),
      price,
      category: f.category,
      details: f.location.trim(),
      description: f.description.trim(),
      location: f.location.trim(),
      images,
    }
    if (images.length === 0) productData.image = '📦'
    setProductBusy('saving')
    try {
      if (editingProductId) {
        const updated = await marketplaceApi.updateProduct(editingProductId, productData)
        setSellerProducts((items) => items.map((item) => (item.id === updated.id ? updated : item)))
        alert('Product updated successfully!')
      } else {
        const created = await marketplaceApi.createProduct({ ...productData, sellerId: Number(seller.id) })
        setSellerProducts((items) => [...items, created])
        trackEvent('product_published', { category: f.category, image_count: images.length })
        alert('Product published successfully!')
      }
      closeProductForm()
      refreshCatalogue()
    } catch (error) {
      setProductFormError(error.message)
      setProductBusy('')
    }
  }

  const addProductToCart = async (product) => {
    if (orderBusy) return
    if (!buyer?.id) {
      alert('Please create a buyer account before adding items to your cart.')
      setShowAccount(true)
      return
    }
    try {
      const nextCart = await marketplaceApi.addCartItem(buyer.id, { productId: Number(product.id), quantity: 1 })
      setCart(cartItemsFromResponse(nextCart))
      setCartId(nextCart.id)
      trackEvent('cart_item_added', { category: product.category })
      alert('Product added to cart!')
    } catch (error) {
      alert(error.message)
    }
  }
  const addToCart = () => addProductToCart(selectedProduct)

  const contactSeller = () => {
    const message = `Hello, I found your ${selectedProduct.name} on Sekayi. Is it still available?`
    const digits = normalizeWhatsapp(selectedProduct.seller?.whatsapp)
    if (!digits) return alert('This seller has no valid WhatsApp number.')
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, '_blank')
    trackEvent('seller_contact_clicked', { category: selectedProduct.category })
  }

  const placeOrder = async () => {
    if (!buyer?.id) {
      alert('Please create a buyer account before placing an order.')
      setShowAccount(true)
      return
    }
    if (orderInFlightRef.current) return

    orderInFlightRef.current = true
    setOrderBusy(true)
    let handoffWindow = null
    try {
      const checkoutAttempt = getOrCreateCheckoutAttempt(
        buyer.id,
        cartIdRef.current,
        cartRef.current,
      )
      handoffWindow = window.open('about:blank', '_blank')
      if (handoffWindow) {
        handoffWindow.opener = null
        handoffWindow.document.title = 'Saving your Sekayi enquiry'
        handoffWindow.document.body.textContent = 'Your enquiry is being saved. WhatsApp will open only after it is saved.'
      }

      const order = await marketplaceApi.createOrder(
        buyer.id,
        buyer.location,
        checkoutAttempt.id,
      )
      const handoffs = buildOrderHandoffs(order, buyer)
      const firstAvailableHandoff = handoffs.find((handoff) => handoff.url)
      const clearCurrentCart = shouldClearCartAfterOrder(
        order,
        cartIdRef.current,
        cartRef.current,
        checkoutAttempt,
      )
      const cartPreserved = cartRef.current.length > 0 && !clearCurrentCart

      if (clearCurrentCart) setCart([])
      setShowCart(false)
      if (firstAvailableHandoff && handoffWindow && !handoffWindow.closed) {
        try {
          handoffWindow.location.replace(firstAvailableHandoff.url)
        } catch {
          handoffWindow.close()
        }
      } else {
        handoffWindow?.close()
      }

      if (!order.replayed) {
        trackEvent('order_placed', { item_count: cartCount })
      }
      setOrderHandoff({
        id: order.id,
        handoffs,
        recovered: Boolean(order.replayed),
        cartPreserved,
      })
      clearCheckoutAttempt(buyer.id, checkoutAttempt.id)
    } catch (error) {
      if (handoffWindow && !handoffWindow.closed) handoffWindow.close()
      alert(
        "We couldn't confirm this checkout. Your cart has been kept; retrying is safe and will recover any enquiry already saved.",
      )
    } finally {
      orderInFlightRef.current = false
      setOrderBusy(false)
    }
  }

  const cartCount = cart.reduce((n, item) => n + item.quantity, 0)
  const cartTotal = cart.reduce((t, item) => t + Number(String(item.price).replace(/[^0-9.]/g, '')) * item.quantity, 0)
  const recentlyAddedProducts = recentProducts.slice(0, 8)
  const totalPages = Math.max(1, Math.ceil(catTotal / PAGE_SIZE))
  const pendingSearch = search.trim() !== debouncedSearch
  const showCatLoading = catLoading || pendingSearch

  const clearBrowse = () => {
    setViewAll(false)
    setCategory('All')
    setSearch('')
    setDebouncedSearch('')
    setPage(0)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const clearSearch = () => {
    if (category === 'All') {
      clearBrowse()
      return
    }
    setSearch('')
    setDebouncedSearch('')
    setPage(0)
  }
  const viewAllSearchResults = () => {
    shouldScrollToListingRef.current = true
    setCatLoading(true)
    setViewAll(true)
    setPage(0)
  }
  const pickCategory = (key) => {
    trackEvent('category_selected', { category: key })
    if (category !== key || !browsing) setCatLoading(true)
    setViewAll(true)
    setCategory(key)
    setPage(0)
  }
  const toggleCategoryScroll = () => {
    const scroller = categoryScrollerRef.current
    if (!scroller) return
    if (scroller.clientWidth > 0 && scroller.scrollWidth <= scroller.clientWidth) {
      setAllCategoriesOpen(false)
      return
    }
    const next = !allCategoriesOpen
    scroller.scrollLeft = next ? scroller.scrollWidth : 0
    setAllCategoriesOpen(next)
  }
  const goHome = () => {
    const marketUrl = new URL(getMarketHref(import.meta.env.BASE_URL), window.location.origin)
    window.history.pushState({}, '', marketUrl.pathname)
    setShopRouteId(null)
    setShopPage(0)
    setSelectedProduct(null)
    setDetailLoading(false)
    setDetailError('')
    setShareTarget(null)
    clearBrowse()
  }

  const openDashboard = () => {
    if (!seller?.id) {
      alert('Please register as a seller first.')
      return
    }
    setShowSellerDashboard(true)
  }

  const personFields = (form, setForm, ph = 'Your name') => (
    <>
      <Field label="Name">
        <input type="text" placeholder={ph} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </Field>
      <Field label="WhatsApp number">
        <input type="tel" placeholder="e.g. 0771 234 567" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
      </Field>
      <Field label="Location">
        <input type="text" placeholder="Town or suburb" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
      </Field>
    </>
  )

  const riderCards = (heading) => (
    <>
      <p className="muted">{heading}</p>
      {riders.map((rider) => (
        <div className="panel-card" key={rider.id}>
          <h4>{rider.name}</h4>
          <p className="meta location-meta"><MapPin size={14} /> {rider.location}</p>
          <p className="meta"><Bike size={14} /> {rider.vehicle}</p>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={() => contactRider(rider)}><MessageCircle size={16} /> Contact</button>
            {riderDirectory.owns(rider) && (
              <>
                <button type="button" className="btn" disabled={riderDirectory.busy} onClick={() => startRiderEdit(rider)}><Pencil size={16} /> Edit</button>
                <button type="button" className="btn danger" disabled={riderDirectory.busy} onClick={() => removeRider(rider)}><Trash2 size={16} /> Remove</button>
              </>
            )}
          </div>
        </div>
      ))}
      <button type="button" className="btn block" onClick={newRider}><Plus size={16} /> Register another rider</button>
    </>
  )

  const riderStatus = (
    <>
      {riderDirectory.loading && <p role="status" className="muted">Loading registered riders…</p>}
      {riderDirectory.error && (
        <div role="alert">
          <p>{riderDirectory.error}</p>
          <button type="button" className="btn" disabled={riderDirectory.busy} onClick={riderDirectory.refresh}>Retry loading riders</button>
        </div>
      )}
    </>
  )

  const productGallery = selectedProduct
    ? selectedProduct.images?.length
      ? selectedProduct.images
      : [productImageSrc(selectedProduct)].filter((s) => usableImage(s))
    : []
  const safeIndex = selectedPhotoIndex >= productGallery.length ? 0 : selectedPhotoIndex
  const heroProducts = [...featuredProducts, ...popular]
    .filter((product) => usableImage(productImageSrc(product)))
    .slice(0, 8)
  const heroShowcaseProducts = [...heroProducts, ...heroProducts]

  const menuItems = [
    [Home, 'Marketplace', () => goHome()],
    [Home, 'Sekayi homepage', () => window.location.assign(getHomeHref(import.meta.env.BASE_URL))],
    [User, 'My Account', () => setShowAccount(true)],
    [ShoppingCart, 'My Cart', () => setShowCart(true)],
    [Bike, 'Rider', () => setShowRiderForm(true)],
    [Store, 'Sell on Sekayi', () => setShowSellerForm(true)],
    [Briefcase, 'SekayiWorkers — Work • Skills • Opportunities', () => window.location.assign(getWorkersHref(import.meta.env.BASE_URL))],
  ]

  return (
    <div className="app">
      <header className={`header${shopRouteId === null ? ' home-header' : ''}${headerSearchOpen && shopRouteId === null ? ' search-open' : ''}`}>
        <a
          className="market-home-link"
          href={getHomeHref(import.meta.env.BASE_URL)}
          aria-label="Sekayi homepage"
          title="Sekayi homepage"
          data-testid="link-sekayi-home"
        >
          <Home size={19} aria-hidden="true" />
        </a>
        <div className="logo">
          <img className="bear" src={`${import.meta.env.BASE_URL}sekayi-logo.png`} alt="Sekayi" />
          <p className="tagline">Simple • Local • Trusted</p>
        </div>
        <div className="header-actions">
          {shopRouteId === null && (
            <button
              type="button"
              className="icon-btn header-search-toggle"
              aria-label={headerSearchOpen ? 'Close search' : 'Open search'}
              aria-expanded={headerSearchOpen}
              aria-controls="sekayi-header-search"
              onClick={() => setHeaderSearchOpen((open) => !open)}
            >
              <Search size={20} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <button
            className="icon-btn"
            type="button"
            aria-label={showMenu ? 'Close menu' : 'Open menu'}
            aria-expanded={showMenu}
            aria-controls="sekayi-side-menu"
            onClick={() => setShowMenu((open) => !open)}
          >
            <Menu size={22} />
          </button>
        </div>
        <div
          className="header-search-panel"
          id="sekayi-header-search"
          hidden={!headerSearchOpen || shopRouteId !== null}
        >
          <div className="search header-search">
            <Search size={18} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search products"
              placeholder="What are you looking for?"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0) }}
            />
            {search && (
              <button type="button" className="icon-btn small" aria-label="Clear search" onClick={clearSearch}>
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        <nav className="desktop-nav" aria-label="Desktop primary">
          <button type="button" className="desktop-nav-item" onClick={goHome}><Home size={18} /> Home</button>
          <button type="button" className="desktop-nav-item" onClick={() => setShowSellerForm(true)}><Store size={18} /> Sell</button>
          <button type="button" className="desktop-nav-item" onClick={() => setShowRiderForm(true)}><Bike size={18} /> Rider</button>
          <button
            type="button"
            className="desktop-nav-item desktop-nav-cart"
            aria-label={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'Cart'}
            onClick={() => setShowCart(true)}
          >
            <span className="nav-icon"><ShoppingCart size={18} />{cartCount > 0 && <b className="badge">{cartCount}</b>}</span>
            Cart
          </button>
          <button type="button" className="desktop-nav-item" onClick={() => setShowAccount(true)}><User size={18} /> Account</button>
          {seller?.id && (
            <button type="button" className="desktop-nav-item" onClick={openDashboard}><Package size={18} /> Dashboard</button>
          )}
        </nav>
      </header>

      {showMenu && (
        <div className="menu-overlay" onClick={() => setShowMenu(false)}>
          <div className="side-menu" id="sekayi-side-menu" role="dialog" aria-modal="true" aria-label="Sekayi navigation" onClick={(e) => e.stopPropagation()}>
            <div className="side-menu-header">
              <h2>Sekayi Menu</h2>
              <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setShowMenu(false)}><X size={20} /></button>
            </div>
            {menuItems.map(([Icon, label, action]) => (
              <button type="button" key={label} className="menu-item" onClick={() => { setShowMenu(false); action() }}>
                <Icon size={18} /> {label}
              </button>
            ))}
            <button type="button" className="menu-item" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </div>
      )}

      <main className={shopRouteId === null ? 'home-layout' : 'storefront-layout'}>
        {shopRouteId !== null ? (
          <StorefrontPage
            shop={shop}
            loading={shopLoading}
            error={shopError}
            products={shopProducts}
            productsError={shopProductsError}
            productsLoading={shopProductsLoading}
            total={shopProductsTotal}
            page={shopPage}
            pageSize={PAGE_SIZE}
            onBack={goHome}
            onRetry={() => setShopReload((key) => key + 1)}
            onContact={contactShop}
            onShareShop={() => shop && beginShopShare(shop)}
            onOpenProduct={viewProduct}
            onOpenShop={openShop}
            shopHrefForId={(id) => sellerShopUrl(id)}
            onPageChange={setShopPage}
          />
        ) : (
        <>
        <section className="hero">
          {heroShowcaseProducts.length > 0 && (
            <div className="hero-showcase" data-testid="hero-product-showcase" aria-hidden="true">
              {[false, true].map((reverse, trackIndex) => (
                <div className={`hero-showcase-track${reverse ? ' reverse' : ''}`} key={trackIndex}>
                  {heroShowcaseProducts.map((product, imageIndex) => (
                    <div className="hero-product-tile" key={`${trackIndex}-${product.id}-${imageIndex}`}>
                      <img
                        src={productImageSrc(product)}
                        alt=""
                        loading={imageIndex < 2 ? 'eager' : 'lazy'}
                        decoding="async"
                      />
                      <span className="hero-product-price" data-testid={`hero-price-${trackIndex}-${imageIndex}-${product.id}`}>
                        {money(product.price)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="hero-wash" aria-hidden="true" />
          <div className="hero-content">
            <div className="hero-copy">
              <h2>Buy &amp; Sell Local</h2>
              <p>Discover products from sellers around Zimbabwe.</p>
            </div>
          </div>
        </section>

        {compactSearchActive && (
          <section className="search-preview" data-testid="search-preview" aria-labelledby="search-preview-title" aria-busy={showCatLoading}>
            <div className="section-title">
              <h3 id="search-preview-title">Search results</h3>
              <button type="button" className="link-btn" onClick={clearBrowse}>Clear search</button>
            </div>
            <p className="search-preview-query">Matches for “{search.trim()}”</p>
            {showCatLoading ? (
              <div className="search-preview-grid" data-testid="search-preview-loading" aria-busy="true" aria-label="Loading search results">
                {Array.from({ length: 4 }, (_, index) => (
                  <div className="product-card skeleton search-preview-skeleton" key={index}>
                    <div className="thumb" />
                    <div className="card-body">
                      <div className="sk-line" />
                      <div className="sk-line short" />
                    </div>
                  </div>
                ))}
              </div>
            ) : catError ? (
              <StateBox title="Could not load search results" text={catError} action="Try again" onAction={refreshCatalogue} />
            ) : searchPreviewItems.length === 0 ? (
              <StateBox
                icon={Search}
                title={`No products found for "${search.trim()}"`}
                text="Try another search term, or clear the search to return to the marketplace."
                action="Clear search"
                onAction={clearBrowse}
              />
            ) : (
              <>
                <div className="search-preview-grid" data-testid="search-preview-products">
                  {searchPreviewItems.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpen={viewProduct}
                      onSellerOpen={openShop}
                      sellerShopHref={product.sellerId ? sellerShopUrl(product.sellerId) : ''}
                    />
                  ))}
                </div>
                <div className="search-preview-footer">
                  <span className="search-preview-count">
                    Showing {searchPreviewItems.length} of {searchPreviewTotal} matching products
                  </span>
                  <button type="button" className="btn primary" onClick={viewAllSearchResults}>
                    View All Results <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {sellerSessionError && (
          <div className="banner" role="alert">
            <span>{sellerSessionError}</span>
            <button type="button" className="link-btn" onClick={() => setSellerCheckKey((k) => k + 1)}>Retry</button>
          </div>
        )}
        {apiError && (
          <div className="banner" role="alert">
            <span>{apiError}</span>
            <button type="button" className="icon-btn small" aria-label="Dismiss" onClick={() => setApiError('')}><X size={16} /></button>
          </div>
        )}

        <section className="categories">
          <div className="section-title categories-title">
            <h3>Shop by Category</h3>
            <button
              type="button"
              className="link-btn"
              aria-pressed={allCategoriesOpen}
              aria-controls="sekayi-category-list"
              onClick={toggleCategoryScroll}
            >
              {allCategoriesOpen ? 'Back to start' : 'See all'}
            </button>
          </div>
          <div className="category-scroller" ref={categoryScrollerRef} data-testid="category-scroller">
            <div id="sekayi-category-list" className="category-grid">
              {CATEGORIES.map(([key, label, Icon]) => (
                <button
                  type="button"
                  key={key}
                  data-category={key}
                  className={category === key ? 'active' : ''}
                  aria-pressed={category === key}
                  onClick={() => pickCategory(key)}
                >
                  <span className="category-icon-circle"><Icon size={18} aria-hidden="true" /></span>
                  <span className="category-label">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {!browsing && (
          <section className="featured-section" aria-labelledby="featured-products-title">
            <div className="section-title">
              <h3 id="featured-products-title">Featured for You</h3>
            </div>
            {popularLoading ? (
              <div className="featured-skeletons"><CardSkeletons count={2} /></div>
            ) : popularError ? (
              <StateBox title="Could not load featured products" text={popularError} action="Try again" onAction={refreshCatalogue} />
            ) : featuredProducts.length === 0 ? (
              <StateBox title="No featured products yet" text="New products from local sellers will appear here." />
            ) : (
              <FeaturedProductCarousel
                products={featuredProducts}
                onOpen={viewProduct}
                onSellerOpen={openShop}
                sellerShopHrefFor={(product) => product.sellerId ? sellerShopUrl(product.sellerId) : ''}
                onAddToCart={addProductToCart}
              />
            )}
          </section>
        )}

        <section className="popular" data-testid="product-listing-results" ref={productListingRef}>
          <div className="section-title">
            <h3>
              {!browsing ? 'Popular Products' : debouncedSearch ? 'Search Results' : category !== 'All' ? category : 'All Products'}
            </h3>
            {browsing ? (
              <button type="button" className="link-btn" onClick={clearBrowse}><ArrowLeft size={16} /> Back to popular</button>
            ) : (
              <button type="button" className="link-btn" onClick={() => { setCatLoading(true); setViewAll(true); setPage(0) }}>View all <ChevronRight size={16} /></button>
            )}
          </div>

          {!browsing ? (
            popularLoading ? <CardSkeletons count={6} /> :
            popularError ? <StateBox title="Could not load products" text={popularError} action="Try again" onAction={refreshCatalogue} /> :
            popular.length === 0 ? <StateBox title="More products coming soon" text="Browse Featured and Recently Added above for current listings." /> :
            <div className="products">{popular.map((p) => <ProductCard key={p.id} product={p} onOpen={viewProduct} onSellerOpen={openShop} sellerShopHref={p.sellerId ? sellerShopUrl(p.sellerId) : ''} />)}</div>
          ) : showCatLoading ? <CardSkeletons count={6} /> :
            catError ? <StateBox title="Could not load products" text={catError} action="Try again" onAction={refreshCatalogue} /> :
            catItems.length === 0 ? (
              <StateBox
                icon={Search}
                title={debouncedSearch ? `No products found for "${debouncedSearch}"` : 'No products in this category yet'}
                text="Try a different word or category."
                action="Clear filters"
                onAction={clearBrowse}
              />
            ) : (
              <>
                <p className="result-count">{catTotal} product{catTotal === 1 ? '' : 's'}</p>
                <div className="products">{catItems.map((p) => <ProductCard key={p.id} product={p} onOpen={viewProduct} onSellerOpen={openShop} sellerShopHref={p.sellerId ? sellerShopUrl(p.sellerId) : ''} />)}</div>
                {totalPages > 1 && (
                  <div className="pager">
                    <button type="button" className="btn" disabled={page === 0} onClick={() => { setPage((n) => n - 1); window.scrollTo({ top: 0 }) }}><ChevronLeft size={16} /> Previous</button>
                    <span>Page {page + 1} of {totalPages}</span>
                    <button type="button" className="btn" disabled={page + 1 >= totalPages} onClick={() => { setPage((n) => n + 1); window.scrollTo({ top: 0 }) }}>Next <ChevronRight size={16} /></button>
                  </div>
                )}
              </>
            )}
        </section>

        {!browsing && (
          <section className="recently-added" aria-labelledby="recently-added-title">
            <div className="section-title">
              <h3 id="recently-added-title">Recently Added</h3>
              <button type="button" className="link-btn" onClick={() => { setViewAll(true); setCategory('All'); setPage(0) }}>
                View all <ChevronRight size={16} />
              </button>
            </div>
            {recentLoading ? (
              <CardSkeletons count={4} />
            ) : recentError ? (
              <StateBox title="Could not load recently added products" text={recentError} action="Try again" onAction={refreshCatalogue} />
            ) : recentlyAddedProducts.length === 0 ? (
              <StateBox title="No recent products yet" text="New listings will appear here." />
            ) : (
              <div className="products" data-testid="recently-added-products">
                {recentlyAddedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onOpen={viewProduct}
                    onSellerOpen={openShop}
                    sellerShopHref={product.sellerId ? sellerShopUrl(product.sellerId) : ''}
                  />
                ))}
              </div>
            )}
          </section>
        )}
        {!browsing && (
          <section className="explore-shops" aria-labelledby="explore-shops-title">
            <div className="section-title">
              <h3 id="explore-shops-title">Explore Shops</h3>
              {exploreShopsTotal > 6 && (
                <button type="button" className="link-btn" onClick={() => { setShowAllShops((value) => !value); setExploreShopsPage(0) }}>
                  {showAllShops ? 'Featured shops' : 'View all shops'} <ChevronRight size={16} />
                </button>
              )}
            </div>
            {exploreShopsLoading ? (
              <div className="shop-grid" role="status" aria-label="Loading shops">
                {Array.from({ length: showAllShops ? 6 : 3 }, (_, index) => <div className="shop-card skeleton-shop" key={index} />)}
              </div>
            ) : exploreShopsError ? (
              <StateBox title="Could not load shops" text={exploreShopsError} action="Try again" onAction={refreshCatalogue} />
            ) : exploreShops.length === 0 ? (
              <StateBox icon={Store} title="No shops yet" text="Seller storefronts will appear here." />
            ) : (
              <>
                <div className="shop-grid">
                  {exploreShops.map((shopCard) => (
                    <ShopCard
                      key={shopCard.id}
                      shop={shopCard}
                      href={sellerShopUrl(shopCard.id)}
                      onOpen={openShop}
                      onShare={beginShopShare}
                    />
                  ))}
                </div>
                {showAllShops && Math.ceil(exploreShopsTotal / 12) > 1 && (
                  <div className="pager">
                    <button type="button" className="btn" disabled={exploreShopsPage === 0} onClick={() => setExploreShopsPage((value) => value - 1)}>
                      <ChevronLeft size={16} /> Previous
                    </button>
                    <span>Page {exploreShopsPage + 1} of {Math.ceil(exploreShopsTotal / 12)}</span>
                    <button type="button" className="btn" disabled={exploreShopsPage + 1 >= Math.ceil(exploreShopsTotal / 12)} onClick={() => setExploreShopsPage((value) => value + 1)}>
                      Next <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
        </>
        )}
      </main>

      <footer className="about-footer" aria-labelledby="about-sekayi-title">
        <div className="about-footer-inner">
          <section className="about-footer-intro">
            <h2 id="about-sekayi-title">About Sekayi</h2>
            <p>Sekayi is a Zimbabwean online marketplace connecting buyers, sellers and delivery riders.</p>
            <p>Our mission is to make it easier for local businesses and individuals to reach customers online.</p>
          </section>

          <div className="about-footer-groups">
            <section>
              <h3>For Buyers</h3>
              <p>Discover and contact local sellers.</p>
            </section>
            <section>
              <h3>For Sellers</h3>
              <p>List products and reach more potential customers.</p>
            </section>
            <section>
              <h3>For Riders</h3>
              <p>Connect with customers and support local deliveries.</p>
            </section>
          </div>

          <section className="about-footer-support" aria-labelledby="customer-support-title">
            <h3 id="customer-support-title">Customer Support</h3>
            <a href="tel:+263779701742">+263 779 701 742</a>
            <a href="https://wa.me/263779701742" target="_blank" rel="noopener noreferrer">WhatsApp</a>
            <a href="mailto:chidzere777@gmail.com">chidzere777@gmail.com</a>
          </section>

          <p className="about-footer-bottom">© {new Date().getFullYear()} Sekayi</p>
          <a className="about-footer-admin" href={`${import.meta.env.BASE_URL}admin/bulk-listings`}>Administrator access</a>
        </div>
      </footer>
      {showWelcomeSplash && <WelcomeSplash onComplete={() => setShowWelcomeSplash(false)} />}

      <a
        className="workers-quick-fab"
        href={getWorkersHref(import.meta.env.BASE_URL)}
        aria-label="Go to SekayiWorkers"
        data-testid="link-sekayi-workers-shortcut"
      >
        <HardHat size={16} strokeWidth={2.2} aria-hidden="true" />
        <span>SekayiWorkers</span>
      </a>

      <nav className={`bottom-nav${shopRouteId === null ? ' home-bottom-nav' : ''}`} aria-label="Primary">
        <button type="button" className="nav-item active" onClick={goHome}><Home size={20} /><span>Home</span></button>
        <button type="button" className="nav-item" onClick={() => setShowSellerForm(true)}><Store size={20} /><span>Sell</span></button>
        <button type="button" className="nav-item" onClick={() => setShowRiderForm(true)}><Bike size={20} /><span>Rider</span></button>
        <button type="button" className="nav-item" onClick={() => setShowCart(true)}>
          <span className="nav-icon"><ShoppingCart size={20} />{cartCount > 0 && <b className="badge">{cartCount}</b>}</span><span>Cart</span>
        </button>
        <button type="button" className="nav-item" onClick={() => setShowAccount(true)}><User size={20} /><span>Account</span></button>
        <button type="button" className="nav-item" onClick={openDashboard}><Package size={20} /><span>Dashboard</span></button>
      </nav>

      {selectedProduct && (
        <Modal title="Product" onClose={closeProduct}>
          <div className="detail-image">
            {productGallery.length === 0 ? (
              <Package size={48} aria-hidden="true" />
            ) : (
              <>
                <img src={productGallery[safeIndex]} alt={`${selectedProduct.name} photo ${safeIndex + 1}`} decoding="async" onClick={() => openImage(productGallery[safeIndex])} />
                {productGallery.length > 1 && (
                  <div className="photo-navigation">
                    <button type="button" className="icon-btn small" aria-label="Previous photo" onClick={() => setSelectedPhotoIndex(safeIndex === 0 ? productGallery.length - 1 : safeIndex - 1)}><ChevronLeft size={18} /></button>
                    <span>Photo {safeIndex + 1} of {productGallery.length}</span>
                    <button type="button" className="icon-btn small" aria-label="Next photo" onClick={() => setSelectedPhotoIndex(safeIndex === productGallery.length - 1 ? 0 : safeIndex + 1)}><ChevronRight size={18} /></button>
                  </div>
                )}
              </>
            )}
          </div>
          {detailLoading && <p className="muted small-note">Loading all photos…</p>}
          {detailError && (
            <div className="banner" role="alert">
              <span>Could not load full details: {detailError}</span>
              <button type="button" className="link-btn" onClick={() => openProduct(selectedProduct)}>Retry</button>
            </div>
          )}
          <h3 className="detail-name">{selectedProduct.name}</h3>
          <p className="detail-price">{money(selectedProduct.price)}</p>
          {selectedProduct.details && <p className="muted">{selectedProduct.details}</p>}
          {selectedProduct.description && <p className="detail-desc">{selectedProduct.description}</p>}
          {selectedProduct.seller && (
            <div className="panel-card">
              <p><strong>Seller:</strong> {selectedProduct.seller.name}</p>
              <p className="meta location-meta"><MapPin size={14} /> {selectedProduct.seller.location}</p>
              <a
                className="link-btn"
                href={sellerShopUrl(selectedProduct.seller.id)}
                onClick={(event) => { event.preventDefault(); openShop(selectedProduct.seller.id) }}
              >
                <Store size={16} /> View Shop
              </a>
            </div>
          )}
          <div className="btn-row stack">
                <button type="button" className="btn primary block" disabled={orderBusy} onClick={addToCart}><ShoppingCart size={18} /> Add to Cart</button>
            <button type="button" className="btn block" onClick={contactSeller}><MessageCircle size={18} /> Contact Seller</button>
            <button type="button" className="btn block" onClick={() => beginProductShare(selectedProduct)}><Share2 size={18} /> Share Product</button>
          </div>
        </Modal>
      )}

      {shareTarget && (
        <Modal title={shareTarget.kind === 'shop' ? 'Share shop' : 'Share product'} onClose={() => setShareTarget(null)}>
          <div className="share-product-summary">
            {shareTarget.kind === 'shop'
              ? <div className="shop-share-mark"><Store size={25} /></div>
              : <Thumb product={shareTarget.value} className="mini" />}
            <div>
              <strong>{shareTarget.value.name}</strong>
              {shareTarget.kind === 'product' && <span>{money(shareTarget.value.price)}</span>}
              {shareTarget.kind === 'shop' && shareTarget.value.location && <span className="location-text">{shareTarget.value.location}</span>}
              <small>Sekayi · Zimbabwe</small>
            </div>
          </div>
          {typeof navigator.share === 'function' ? (
            <button type="button" className="btn primary block" onClick={shareWithDevice}>
              <Share2 size={18} /> Share using your device
            </button>
          ) : (
            <p className="muted" role="status">Device sharing is not supported here. Use WhatsApp or copy the link.</p>
          )}
          <a
            className="btn block"
            href={`https://wa.me/?text=${encodeURIComponent(shareMessage(shareTarget))}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} /> Share on WhatsApp
          </a>
          <Field label={shareTarget.kind === 'shop' ? 'Shop link' : 'Product link'}>
            <input aria-label={shareTarget.kind === 'shop' ? 'Shop link' : 'Product link'} type="url" readOnly value={shareTargetUrl(shareTarget)} onFocus={(event) => event.currentTarget.select()} />
          </Field>
          <button type="button" className="btn block" onClick={copyShareLink}>Copy link</button>
          {shareCopied && <p className="muted" role="status">{shareTarget.kind === 'shop' ? 'Shop link copied.' : 'Product link copied.'}</p>}
          {shareError && <p className="form-error" role="status">{shareError}</p>}
        </Modal>
      )}

      {showSellerForm && (
        <Modal title="Sell on Sekayi" onClose={() => setShowSellerForm(false)}>
          <p className="muted">Register your seller details. You can add products afterwards from your dashboard.</p>
          {personFields(sellerForm, setSellerForm, 'Seller or business name')}
          <button
            type="button"
            className="btn primary block"
            disabled={sellerBusy}
            onClick={async () => {
              const body = { name: sellerForm.name.trim(), whatsapp: sellerForm.whatsapp.trim(), location: sellerForm.location.trim() }
              if (!body.name || !body.whatsapp || !body.location) return alert('Please complete all fields.')
              setSellerBusy(true)
              try {
                const created = await marketplaceApi.createSeller(body)
                const createdSeller = created?.seller ?? created
                trackEvent('seller_registered')
                localStorage.setItem('sekayiSeller', JSON.stringify(createdSeller))
                setSeller(createdSeller)
                setSellerRecoveryCode(created?.recoveryCode || '')
                setSellerForm(EMPTY_PERSON)
                setShowSellerForm(false)
                setShowSellerDashboard(true)
              } catch (error) {
                alert(error.message)
              } finally {
                setSellerBusy(false)
              }
            }}
          >
            {sellerBusy ? 'Registering…' : 'Register as Seller'}
          </button>
          <hr />
          <p className="muted">Already have a seller shop on another device? Paste your one-time recovery code below.</p>
          <Field label="Seller recovery code">
            <input
              type="text"
              value={sellerRecoveryInput}
              onChange={(event) => setSellerRecoveryInput(event.target.value)}
              placeholder="Paste recovery code"
              autoComplete="off"
            />
          </Field>
          <button
            type="button"
            className="btn block"
            disabled={sellerRecoveryBusy}
            onClick={async () => {
              const code = sellerRecoveryInput.trim()
              if (!code) return alert('Please enter your seller recovery code.')
              setSellerRecoveryBusy(true)
              try {
                const recovered = await marketplaceApi.recoverSeller(code)
                const recoveredSeller = recovered?.seller ?? recovered
                localStorage.setItem('sekayiSeller', JSON.stringify(recoveredSeller))
                setSeller(recoveredSeller)
                setSellerRecoveryCode(recovered?.recoveryCode || '')
                setSellerRecoveryInput('')
                setShowSellerForm(false)
                setShowSellerDashboard(true)
              } catch (error) {
                alert(error.message)
              } finally {
                setSellerRecoveryBusy(false)
              }
            }}
          >
            {sellerRecoveryBusy ? 'Recovering…' : 'Recover Seller Account'}
          </button>
        </Modal>
      )}

      {showSellerDashboard && seller && (
        <Modal title="Seller Dashboard" onClose={() => { setShowSellerDashboard(false); setEditingSeller(false) }} wide>
          <div className="panel-card">
            {editingSeller ? (
              <>
                {personFields(sellerEditForm, setSellerEditForm, 'Business name')}
                <Field label="Shop description (optional)">
                  <textarea
                    rows={3}
                    value={sellerEditForm.product}
                    onChange={(event) => setSellerEditForm({ ...sellerEditForm, product: event.target.value })}
                    placeholder="Tell buyers what your shop offers"
                  />
                </Field>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      const body = {
                        name: sellerEditForm.name.trim(),
                        whatsapp: sellerEditForm.whatsapp.trim(),
                        location: sellerEditForm.location.trim(),
                        product: sellerEditForm.product.trim(),
                      }
                      if (!body.name || !body.whatsapp || !body.location) return alert('Please complete all fields.')
                      marketplaceApi.updateSeller(seller.id, body).then((updated) => {
                        setSeller(updated)
                        localStorage.setItem('sekayiSeller', JSON.stringify(updated))
                        setEditingSeller(false)
                        alert('Seller details updated successfully!')
                      }).catch((error) => alert(error.message))
                    }}
                  >Save</button>
                  <button type="button" className="btn" onClick={() => setEditingSeller(false)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <h4>{seller.name}</h4>
                {seller.product && <p className="muted">{seller.product}</p>}
                <p className="meta">WhatsApp: {seller.whatsapp}</p>
                <p className="meta location-meta"><MapPin size={14} /> {seller.location}</p>
                <div className="stats">
                  <div><strong>{sellerProductsLoading ? '…' : sellerProducts.length}</strong><span>Products</span></div>
                  <div><strong>{sellerOrderCount}</strong><span>Orders</span></div>
                </div>
                <div className="btn-row">
                  <button type="button" className="btn" onClick={() => { setSellerEditForm({ name: seller.name, whatsapp: seller.whatsapp, location: seller.location, product: seller.product || '' }); setEditingSeller(true) }}><Pencil size={16} /> Edit shop details</button>
                  <button type="button" className="btn" onClick={() => { setShowSellerDashboard(false); setEditingSeller(false); openShop(seller.id) }}><Store size={16} /> View public shop</button>
                  <button
                    type="button"
                    className="btn"
                    disabled={sellerRecoveryBusy}
                    onClick={async () => {
                      setSellerRecoveryBusy(true)
                      try {
                        const result = await marketplaceApi.issueSellerRecoveryCode()
                        setSellerRecoveryCode(result?.recoveryCode || '')
                      } catch (error) {
                        alert(error.message)
                      } finally {
                        setSellerRecoveryBusy(false)
                      }
                    }}
                  >{sellerRecoveryBusy ? 'Generating…' : 'New recovery code'}</button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={async () => {
                      const confirmed = window.confirm(
                        'Delete this seller account and its products? Products will be removed from buyer carts. The seller’s lines will be removed from affected orders; orders with no remaining items will be cancelled. Other sellers and buyers will remain.',
                      )
                      if (!confirmed) return
                      try {
                        await marketplaceApi.deleteSeller(seller.id)
                        localStorage.removeItem('sekayiSeller')
                        setSeller(null)
                        setSellerRecoveryCode('')
                        setSellerOrderCount(0)
                        setSellerProducts([])
                        setPopular((items) => items.filter((item) => Number(item.sellerId) !== Number(seller.id)))
                        setShowSellerDashboard(false)
                        refreshCatalogue()
                        alert('Seller account and products deleted.')
                      } catch (error) {
                        alert(error.message)
                      }
                    }}
                  ><Trash2 size={16} /> Delete account</button>
                </div>
                {sellerRecoveryCode && (
                  <div className="panel-card" role="status" style={{ marginTop: 12 }}>
                    <p><strong>Save your one-time seller recovery code</strong></p>
                    <p className="muted">Keep this code somewhere safe. You will need it to restore your shop on a new browser or device. It is only shown once.</p>
                    <input type="text" readOnly value={sellerRecoveryCode} onFocus={(event) => event.currentTarget.select()} aria-label="Seller recovery code" />
                    <div className="btn-row" style={{ marginTop: 8 }}>
                      <button type="button" className="btn primary" onClick={() => navigator.clipboard?.writeText(sellerRecoveryCode)}>Copy code</button>
                      <button type="button" className="btn" onClick={() => setSellerRecoveryCode('')}>I saved it</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="section-title"><h3>My Products</h3>
            <div className="btn-row">
              {import.meta.env.DEV && (
                <a
                  className="btn"
                  href={`${import.meta.env.BASE_URL}admin/bulk-listings`}
                  data-testid="button-open-bulk-photo-listing"
                ><Boxes size={16} /> Bulk Photo Listing</a>
              )}
              <button type="button" className="btn primary" onClick={openAddProduct}><Plus size={16} /> Add Product</button>
            </div>
          </div>
          {sellerProductsLoading ? <CardSkeletons count={2} /> :
            sellerProductsError ? <StateBox title="Could not load your products" text={sellerProductsError} action="Try again" onAction={() => setSellerReload((k) => k + 1)} /> :
            sellerProducts.length === 0 ? <StateBox title="No products published yet" text="Add your first product so buyers can find you." action="Add Product" onAction={openAddProduct} /> :
            sellerProducts.map((product) => (
              <div key={product.id} className="my-product">
                <Thumb product={product} className="mini" />
                <div className="my-product-info">
                  <strong title={product.name}>{product.name}</strong>
                  <span>{money(product.price)}</span>
                  <span className="muted ellipsis">{product.details}</span>
                  <div className="btn-row">
                    <button type="button" className="btn" disabled={editLoadingId === product.id} onClick={() => openEditProduct(product)}><Pencil size={15} /> {editLoadingId === product.id ? 'Loading…' : 'Edit'}</button>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={async () => {
                        if (!window.confirm(`Delete ${product.name}?`)) return
                        try {
                          await marketplaceApi.deleteProduct(product.id)
                          setSellerProducts((items) => items.filter((item) => item.id !== product.id))
                          setPopular((items) => items.filter((item) => item.id !== product.id))
                          refreshCatalogue()
                          alert('Product deleted.')
                        } catch (error) {
                          alert(error.message)
                        }
                      }}
                    ><Trash2 size={15} /> Delete</button>
                  </div>
                </div>
              </div>
            ))}
          <button type="button" className="btn block" onClick={() => setShowSellerDashboard(false)}><ArrowLeft size={16} /> Back to Marketplace</button>
        </Modal>
      )}

      {showProductForm && (
        <Modal title={editingProductId ? 'Edit Product' : 'Add Product'} onClose={() => { if (!productBusy) closeProductForm() }}>
          <p className="muted">List a product for buyers to discover.</p>
          <Field label="Product name">
            <input type="text" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} />
          </Field>
          <Field label="Price (USD)">
            <input type="text" inputMode="decimal" placeholder="e.g. 25" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} />
          </Field>
          <Field label="Category">
            <select value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}>
              <option value="">Select Category</option>
              {CATEGORIES.slice(1).map(([key]) => <option key={key} value={key}>{key}</option>)}
            </select>
          </Field>
          <Field label="Description">
            <textarea rows={3} value={productForm.description} onChange={(e) => setProductForm({ ...productForm, description: e.target.value })} />
          </Field>
          <Field label="Location">
            <input type="text" value={productForm.location} onChange={(e) => setProductForm({ ...productForm, location: e.target.value })} />
          </Field>
          <Field label={`Photos (up to 3, max 2 MB each)`}>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp" multiple disabled={productBusy !== '' || (productForm.images?.length || 0) >= 3} onChange={onPickPhotos} />
          </Field>
          {productBusy === 'reading' && <p className="muted small-note">Reading photos…</p>}
          {productForm.images?.length > 0 && (
            <div className="product-image-previews">
              {productForm.images.map((image, index) => (
                <div className="product-image-preview" key={`${index}-${image.slice(-24)}`}>
                  <img src={image} alt={`Product photo ${index + 1}`} />
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={`Remove photo ${index + 1}`}
                    onClick={() => {
                      const images = productForm.images.filter((_, i) => i !== index)
                      setProductForm((cur) => ({ ...cur, images, image: images[0] || '' }))
                    }}
                  ><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
          {productFormError && <p className="form-error" role="alert">{productFormError}</p>}
          <button type="button" className="btn primary block" disabled={productBusy !== ''} onClick={submitProduct}>
            {productBusy === 'saving' ? 'Saving…' : productBusy === 'reading' ? 'Reading photos…' : editingProductId ? 'Save Changes' : 'Publish Product'}
          </button>
        </Modal>
      )}

      {showCart && (
        <Modal title="My Cart" onClose={() => setShowCart(false)}>
          {cart.length === 0 ? (
            <StateBox icon={ShoppingCart} title="Your cart is empty" text="Add something from the marketplace." />
          ) : (
            <>
              {cart.map((item) => {
                const change = async (fn) => {
                  if (orderBusy) return
                  try {
                    const nextCart = await fn()
                    setCart(cartItemsFromResponse(nextCart))
                    setCartId(nextCart.id)
                  } catch (error) {
                    alert(error.message)
                  }
                }
                return (
                  <div className="cart-item" key={item.id}>
                    <Thumb product={item} className="mini" />
                    <div className="cart-item-info">
                      <h4 title={item.name}>{item.name}</h4>
                      <p className="muted">{money(item.price)}</p>
                      <div className="quantity-controls">
                        <button type="button" aria-label="Decrease quantity" disabled={orderBusy} onClick={() => change(() => marketplaceApi.updateCartItem(buyer.id, item.id, Math.max(1, item.quantity - 1)))}>−</button>
                        <span>{item.quantity}</span>
                        <button type="button" aria-label="Increase quantity" disabled={orderBusy} onClick={() => change(() => marketplaceApi.updateCartItem(buyer.id, item.id, item.quantity + 1))}>+</button>
                        <button type="button" className="link-btn danger-text" disabled={orderBusy} onClick={() => change(() => marketplaceApi.removeCartItem(buyer.id, item.id))}>Remove</button>
                      </div>
                    </div>
                  </div>
                )
              })}
              <div className="cart-total"><span>Total</span><strong>${cartTotal.toFixed(2)}</strong></div>
              <div className="btn-row stack">
                <button type="button" className="btn block" onClick={() => { trackEvent('rider_directory_opened', { source: 'cart' }); setShowRiderList(true) }}><Bike size={18} /> Find a Rider</button>
                <button
                  type="button"
                  className="btn primary block"
                  disabled={orderBusy}
                  onClick={placeOrder}
                >{orderBusy ? 'Placing order…' : 'Place Order'}</button>
              </div>
            </>
          )}
        </Modal>
      )}

      {orderHandoff && (
        <Modal title={`Enquiry #${orderHandoff.id} saved`} onClose={() => setOrderHandoff(null)}>
          <p>
            {orderHandoff.recovered
              ? 'We recovered the enquiry saved by your previous checkout attempt.'
              : 'Your enquiry is saved in Sekayi.'}{' '}
            WhatsApp does not send messages automatically: review each message and press Send yourself.
          </p>
          {orderHandoff.cartPreserved && (
            <p className="muted" role="status">
              Your current cart was kept because it differs from this saved enquiry.
            </p>
          )}
          {orderHandoff.handoffs.length === 0 ? (
            <p className="muted" role="status">
              The enquiry is saved, but seller contact details were unavailable for WhatsApp.
            </p>
          ) : (
            <div className="btn-row stack">
              {orderHandoff.handoffs.map((handoff) => (
                <div key={handoff.sellerId}>
                  <p className="muted">
                    {handoff.sellerName} · {handoff.productCount} {handoff.productCount === 1 ? 'product' : 'products'}
                  </p>
                  {handoff.url ? (
                    <a
                      className="btn block"
                      href={handoff.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open WhatsApp with {handoff.sellerName}
                    </a>
                  ) : (
                    <p className="muted" role="status">
                      This enquiry is saved, but {handoff.sellerName} has no valid WhatsApp number listed.
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {showAccount && (
        <Modal title="My Account" onClose={() => { setShowAccount(false); setEditingBuyer(false) }}>
          {buyerSessionLoading ? (
            <p className="muted">Checking for a saved buyer account…</p>
          ) : buyerSessionError ? (
            <StateBox icon={User} title="Could not verify your account" text="Unable to verify the saved buyer account right now." action="Retry" onAction={() => window.location.reload()} />
          ) : !buyer ? (
            <>
              <p className="muted">Create your buyer account.</p>
              {personFields(buyerForm, setBuyerForm)}
              <button
                type="button"
                className="btn primary block"
                disabled={buyerBusy}
                onClick={async () => {
                  const body = { name: buyerForm.name.trim(), whatsapp: buyerForm.whatsapp.trim(), location: buyerForm.location.trim() }
                  if (!body.name || !body.whatsapp || !body.location) return alert('Please complete all fields.')
                  setBuyerBusy(true)
                  try {
                    const created = await marketplaceApi.createBuyer(body)
                    const newBuyer = created?.buyer ?? created
                    trackEvent('buyer_registered')
                    if (!isValidBuyerId(newBuyer?.id)) throw new Error('Buyer registration returned an invalid account ID.')
                    setBuyer(newBuyer)
                    setBuyerRecoveryCode(created?.recoveryCode || '')
                    setBuyerSessionError(false)
                    setBuyerForm(EMPTY_PERSON)
                    localStorage.setItem('sekayiBuyer', JSON.stringify(newBuyer))
                  } catch (error) {
                    alert(error.message)
                  } finally {
                    setBuyerBusy(false)
                  }
                }}
              >{buyerBusy ? 'Creating…' : 'Create Account'}</button>
              <hr />
              <p className="muted">Already have a buyer account on another device? Paste your one-time recovery code below.</p>
              <Field label="Buyer recovery code">
                <input
                  type="text"
                  value={buyerRecoveryInput}
                  onChange={(event) => setBuyerRecoveryInput(event.target.value)}
                  placeholder="Paste recovery code"
                  autoComplete="off"
                />
              </Field>
              <button
                type="button"
                className="btn block"
                disabled={buyerRecoveryBusy}
                onClick={async () => {
                  const code = buyerRecoveryInput.trim()
                  if (!code) return alert('Please enter your buyer recovery code.')
                  setBuyerRecoveryBusy(true)
                  try {
                    const recovered = await marketplaceApi.recoverBuyer(code)
                    const recoveredBuyer = recovered?.buyer ?? recovered
                    if (!isValidBuyerId(recoveredBuyer?.id)) throw new Error('Buyer recovery returned an invalid account ID.')
                    setBuyer(recoveredBuyer)
                    setBuyerRecoveryCode(recovered?.recoveryCode || '')
                    setBuyerRecoveryInput('')
                    setBuyerSessionError(false)
                    localStorage.setItem('sekayiBuyer', JSON.stringify(recoveredBuyer))
                  } catch (error) {
                    alert(error.message)
                  } finally {
                    setBuyerRecoveryBusy(false)
                  }
                }}
              >{buyerRecoveryBusy ? 'Recovering…' : 'Recover Buyer Account'}</button>
            </>
          ) : editingBuyer ? (
            <>
              <p><strong>Edit your account details</strong></p>
              {personFields(buyerForm, setBuyerForm)}
              <div className="btn-row">
                <button
                  type="button"
                  className="btn primary"
                  disabled={buyerBusy}
                  onClick={async () => {
                    const body = { name: buyerForm.name.trim(), whatsapp: buyerForm.whatsapp.trim(), location: buyerForm.location.trim() }
                    if (!body.name || !body.whatsapp || !body.location) return alert('Please complete all fields.')
                    setBuyerBusy(true)
                    try {
                      const updated = await marketplaceApi.updateBuyer(buyer.id, body)
                      setBuyer(updated)
                      localStorage.setItem('sekayiBuyer', JSON.stringify(updated))
                      setEditingBuyer(false)
                      alert('Account updated successfully!')
                    } catch (error) {
                      alert(error.message)
                    } finally {
                      setBuyerBusy(false)
                    }
                  }}
                >Save Changes</button>
                <button type="button" className="btn" onClick={() => { setBuyerForm({ name: buyer.name, whatsapp: buyer.whatsapp, location: buyer.location }); setEditingBuyer(false) }}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <div className="panel-card">
                <h4>{buyer.name}</h4>
                <p className="meta">WhatsApp: {buyer.whatsapp}</p>
                <p className="meta location-meta"><MapPin size={14} /> {buyer.location}</p>
              </div>
              <div className="btn-row">
                <button type="button" className="btn" onClick={() => { setBuyerForm({ name: buyer.name, whatsapp: buyer.whatsapp, location: buyer.location }); setEditingBuyer(true) }}><Pencil size={16} /> Edit Account</button>
                <button
                  type="button"
                  className="btn"
                  disabled={buyerRecoveryBusy}
                  onClick={async () => {
                    setBuyerRecoveryBusy(true)
                    try {
                      const result = await marketplaceApi.issueBuyerRecoveryCode()
                      setBuyerRecoveryCode(result?.recoveryCode || '')
                    } catch (error) {
                      alert(error.message)
                    } finally {
                      setBuyerRecoveryBusy(false)
                    }
                  }}
                >{buyerRecoveryBusy ? 'Generating…' : 'New recovery code'}</button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={async () => {
                    const confirmed = window.confirm('Delete this buyer account? Its cart and order history will also be permanently deleted. Seller accounts and products will not be affected.')
                    if (!confirmed) return
                    try {
                      await marketplaceApi.deleteBuyer(buyer.id)
                      localStorage.removeItem('sekayiBuyer')
                      setBuyer(null)
                      setBuyerRecoveryCode('')
                      setCart([])
                      setCartId(null)
                      setBuyerForm(EMPTY_PERSON)
                      setEditingBuyer(false)
                      setShowAccount(false)
                      alert('Buyer account deleted.')
                    } catch (error) {
                      alert(error.message)
                    }
                  }}
                ><Trash2 size={16} /> Delete Account</button>
              </div>
              {buyerRecoveryCode && (
                <div className="panel-card" role="status" style={{ marginTop: 12 }}>
                  <p><strong>Save your one-time buyer recovery code</strong></p>
                  <p className="muted">Keep this code somewhere safe. You will need it to restore your account on a new browser or device. It is only shown once.</p>
                  <input type="text" readOnly value={buyerRecoveryCode} onFocus={(event) => event.currentTarget.select()} aria-label="Buyer recovery code" />
                  <div className="btn-row" style={{ marginTop: 8 }}>
                    <button type="button" className="btn primary" onClick={() => navigator.clipboard?.writeText(buyerRecoveryCode)}>Copy code</button>
                    <button type="button" className="btn" onClick={() => setBuyerRecoveryCode('')}>I saved it</button>
                  </div>
                </div>
              )}
            </>
          )}
        </Modal>
      )}

      {showRiderList && (
        <Modal title="Find a Rider" onClose={() => setShowRiderList(false)}>
          {riderStatus}
          {riders.length === 0 && !riderDirectory.loading && !riderDirectory.error ? (
            <StateBox icon={Bike} title="No riders available" action="Register as Rider" onAction={newRider} />
          ) : riderCards('Available riders')}
        </Modal>
      )}

      {showRiderForm && (
        <Modal
          title={editingRiderId !== null ? 'Edit Rider' : registeringRider || riders.length === 0 ? 'Rider Registration' : 'Registered Riders'}
          onClose={() => { setShowRiderForm(false); setEditingRiderId(null); setRegisteringRider(false); setRiderForm(EMPTY_RIDER) }}
        >
          {riderStatus}
          {riderDirectory.legacy.length > 0 && (
            <div className="panel-card">
              <p>Previously registered riders are saved only on this device. Publish them to make their contact details visible to buyers on other devices. Unpublished details will be kept.</p>
              <button type="button" className="btn" disabled={riderDirectory.busy} onClick={riderDirectory.publishLegacy}>
                {riderDirectory.busy ? 'Saving…' : 'Publish saved riders'}
              </button>
            </div>
          )}
          {registeringRider || riders.length === 0 || editingRiderId !== null ? (
            <>
              <p className="muted">Register as a Sekayi rider. Your name, location, vehicle and WhatsApp contact will be available to buyers. Manage your registration from this device.</p>
              {personFields(riderForm, setRiderForm)}
              <Field label="Vehicle type">
                <input type="text" placeholder="e.g. Motorcycle" value={riderForm.vehicle} onChange={(e) => setRiderForm({ ...riderForm, vehicle: e.target.value })} />
              </Field>
              <button
                type="button"
                className="btn primary block"
                disabled={riderDirectory.busy}
                onClick={async () => {
                  const details = { name: riderForm.name.trim(), whatsapp: riderForm.whatsapp.trim(), location: riderForm.location.trim(), vehicle: riderForm.vehicle.trim() }
                  if (!details.name || !details.whatsapp || !details.location || !details.vehicle) return alert('Please complete all fields.')
                  const wasEditing = editingRiderId !== null
                  if (!await riderDirectory.save(details, editingRiderId)) return
                  setRiderForm(EMPTY_RIDER)
                  setEditingRiderId(null)
                  setRegisteringRider(false)
                  setShowRiderForm(false)
                  setShowRiderList(true)
                  alert(wasEditing ? 'Rider details updated.' : 'Rider registration successful!')
                }}
              >{riderDirectory.busy ? 'Saving…' : editingRiderId !== null ? 'Save Rider Changes' : 'Register as Rider'}</button>
            </>
          ) : riderCards('Registered riders — edit/remove is available for registrations managed by this device')}
        </Modal>
      )}

      {viewingImage &&
        createPortal(
          <div className="image-viewer" role="dialog" aria-modal="true" aria-label="Product image viewer" onClick={closeImage}>
            <button type="button" className="icon-btn image-viewer-close" onClick={closeImage} aria-label="Close image"><X size={22} /></button>
            <div className="image-zoom-controls" onClick={(event) => event.stopPropagation()}>
              <button type="button" aria-label="Zoom out" disabled={imageZoom <= 0.5} onClick={() => setImageZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}><ZoomOut size={18} /></button>
              <button type="button" aria-label="Reset zoom" onClick={() => setImageZoom(1)}>{Math.round(imageZoom * 100)}%</button>
              <button type="button" aria-label="Zoom in" disabled={imageZoom >= 3} onClick={() => setImageZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}><ZoomIn size={18} /></button>
            </div>
            <img src={viewingImage} alt="Product" className="image-viewer-img" style={{ transform: `scale(${imageZoom})` }} onClick={(event) => event.stopPropagation()} />
            <a href={viewingImage} download="sekayi-product-image" className="image-download" onClick={(event) => event.stopPropagation()}><Download size={16} /> Save Image</a>
          </div>,
          document.body,
        )}
    </div>
  )
}

export default App
