import { PERMISSION_KEYS, type Me, type PermissionKey } from '@orderflow/shared'
import { LockIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { PageError, PageLoading } from '@/components/page-state'
import { useMe } from '@/features/admin/auth/api'
import { AcceptInvitationPage } from '@/features/admin/auth/accept-invitation-page'
import { DisabledPage } from '@/features/admin/auth/disabled-page'
import { ForgotPasswordPage } from '@/features/admin/auth/forgot-password-page'
import { RegisterPage } from '@/features/admin/auth/register-page'
import { ResetPasswordPage } from '@/features/admin/auth/reset-password-page'
import { SignInPage } from '@/features/admin/auth/sign-in-page'
import { VerifyEmailPage } from '@/features/admin/auth/verify-email-page'
import { CreateStorePage } from '@/features/admin/stores/create-store-page'
import { MembersPage } from '@/features/admin/members/members-page'
import { InProgressPage } from '@/features/admin/fulfillment/in-progress-page'
import { PreparationPage } from '@/features/admin/fulfillment/preparation-page'
import { ReadyListPage } from '@/features/admin/fulfillment/ready-list-page'
import { ShippingPage } from '@/features/admin/shipments/shipping-page'
import { OrderDetailPage } from '@/features/admin/orders/order-detail-page'
import { EditOrderPage, NewOrderPage } from '@/features/admin/orders/order-form-page'
import { OrdersPage } from '@/features/admin/orders/orders-page'
import { CategoriesPage } from '@/features/admin/products/categories-page'
import { ProductDetailPage, type ProductPermissions } from '@/features/admin/products/product-detail-page'
import { ProductFormPage } from '@/features/admin/products/product-form-page'
import { ProductsPage } from '@/features/admin/products/products-page'
import { ReceiptPage } from '@/features/admin/products/receipt-page'
import { LowStockPage } from '@/features/admin/products/low-stock-page'
import { DashboardPage } from '@/features/admin/dashboard/dashboard-page'
import { memberMessages } from '@/features/admin/members/messages'
import { SettingsPage } from '@/features/admin/settings/settings-page'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useUiStore } from '@/stores/ui-store'
import { adminNav } from './admin-nav'
import { AdminLayout } from './layouts/admin-layout'
import { AuthLayout } from './layouts/auth-layout'

type Step = '/sign-in' | '/verify-email' | '/disabled' | '/create-store' | '/'

/** Where this person belongs now: the first onboarding step they have not done. */
function stepFor(me: Me | null): Step {
  if (!me) return '/sign-in'
  if (!me.user.emailVerified) return '/verify-email'
  if (me.disabled) return '/disabled'
  if (!me.membership) return '/create-store'
  return '/'
}

/**
 * Shows `children` only when the person's step is one of `allowed`; anyone
 * else goes to their own step. The server still checks every request: this
 * only spares people screens they cannot use.
 */
function Gate({ allowed, children }: { allowed: Step[]; children: (me: Me | null) => ReactNode }) {
  const me = useMe()
  const location = useLocation()
  if (me.isPending) return <PageLoading />
  if (me.isError) return <PageError onRetry={() => void me.refetch()} />
  const step = stepFor(me.data)
  if (!allowed.includes(step)) {
    return <Navigate to={step} replace state={{ from: location.pathname }} />
  }
  return children(me.data)
}

function MemberArea() {
  const locale = useUiStore((state) => state.locale)
  return (
    <Gate allowed={['/']}>
      {(me) => {
        const membership = me!.membership!
        const nav = adminNav(membership, locale)
        return <AdminLayout membership={membership} email={me!.user.email} nav={nav} />
      }}
    </Gate>
  )
}

/** An employee who types the address sees an inline notice, not the page. */
function Members() {
  const locale = useUiStore((state) => state.locale)
  const me = useMe()
  if (!me.data?.membership?.isOwner) {
    return (
      <Alert>
        <LockIcon aria-hidden />
        <AlertDescription>{memberMessages(locale).notAllowed}</AlertDescription>
      </Alert>
    )
  }
  return <MembersPage />
}

/** What the signed-in member may do in the catalog; the API checks every request anyway. */
function useProductPermissions(): ProductPermissions {
  const membership = useMe().data?.membership
  const can = (key: PermissionKey) => Boolean(membership?.isOwner || membership?.permissions.includes(key))
  return {
    canManage: can('catalog.manage'),
    canReceive: can('inventory.receive'),
    canAdjust: can('inventory.adjust'),
  }
}

/** What the signed-in member may do with orders; every active member reads them (FR-001). */
function useOrderPermissions() {
  const membership = useMe().data?.membership
  const can = (key: PermissionKey) => Boolean(membership?.isOwner || membership?.permissions.includes(key))
  return {
    canCreate: can('orders.create_manual'),
    canLookup: can('customers.read'),
    permissions: PERMISSION_KEYS.filter(can),
  }
}

/** The ready list; the API refuses anyone without `fulfillment.pick` anyway. */
function ReadyList() {
  const permissions = useOrderPermissions()
  return <ReadyListPage canStart={permissions.permissions.includes('fulfillment.pick')} />
}

/**
 * The preparation screen and the in-preparation list open with any of the
 * four preparation keys; the API checks each action's own key (specs/009 R4).
 */
function Preparation() {
  const permissions = useOrderPermissions()
  const me = useMe().data?.user.id ?? ''
  return <PreparationPage me={me} permissions={permissions.permissions} />
}

/**
 * The shipping page opens with either shipping key (specs/010-shipping-tracking
 * research.md R14); each action names its own, and the API checks it anyway.
 */
function Shipping() {
  const permissions = useOrderPermissions().permissions
  if (!permissions.includes('shipping.handover') && !permissions.includes('shipping.update')) {
    return <Navigate to="/orders" replace />
  }
  return <ShippingPage permissions={permissions} />
}

function Orders() {
  return <OrdersPage canCreate={useOrderPermissions().canCreate} />
}

function Order() {
  const permissions = useOrderPermissions()
  return <OrderDetailPage canEdit={permissions.canCreate} permissions={permissions.permissions} />
}

/** Creating and correcting orders need `orders.create_manual`; the API refuses anyone else anyway. */
function NewOrder() {
  const permissions = useOrderPermissions()
  if (!permissions.canCreate) return <Navigate to="/orders" replace />
  return <NewOrderPage canLookup={permissions.canLookup} />
}

function EditOrder() {
  const permissions = useOrderPermissions()
  if (!permissions.canCreate) return <Navigate to=".." relative="path" replace />
  return <EditOrderPage canLookup={permissions.canLookup} />
}

function Products() {
  return <ProductsPage canManage={useProductPermissions().canManage} />
}

function NewProduct() {
  const permissions = useProductPermissions()
  if (!permissions.canManage) return <Navigate to="/products" replace />
  return <ProductFormPage canSetOpening={permissions.canReceive} />
}

function Product() {
  return <ProductDetailPage permissions={useProductPermissions()} />
}

function Categories() {
  return <CategoriesPage canManage={useProductPermissions().canManage} />
}

function NewReceipt() {
  if (!useProductPermissions().canReceive) return <Navigate to="/products" replace />
  return <ReceiptPage />
}

function Dashboard() {
  const membership = useMe().data?.membership
  return membership ? <DashboardPage membership={membership} /> : null
}

/** The merchant admin (lazy loaded by router.tsx, so the storefront never downloads it). */
export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route
          path="sign-in"
          element={<Gate allowed={['/sign-in']}>{() => <SignInPage />}</Gate>}
        />
        <Route
          path="forgot-password"
          element={<Gate allowed={['/sign-in']}>{() => <ForgotPasswordPage />}</Gate>}
        />
        {/* The emailed link works signed in or not: the reset ends every session anyway. */}
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="accept-invitation" element={<AcceptInvitationPage />} />
        <Route
          path="disabled"
          element={<Gate allowed={['/disabled']}>{() => <DisabledPage />}</Gate>}
        />
        <Route
          path="register"
          element={<Gate allowed={['/sign-in']}>{() => <RegisterPage />}</Gate>}
        />
        <Route path="verify-email" element={<VerifyEmailRoute />} />
        <Route
          path="create-store"
          element={<Gate allowed={['/create-store']}>{() => <CreateStorePage />}</Gate>}
        />
      </Route>
      <Route element={<MemberArea />}>
        <Route index element={<Dashboard />} />
        <Route path="members" element={<Members />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/new" element={<NewOrder />} />
        <Route path="orders/:id" element={<Order />} />
        <Route path="orders/:id/edit" element={<EditOrder />} />
        <Route path="fulfillment" element={<ReadyList />} />
        <Route path="fulfillment/orders/:id" element={<Preparation />} />
        <Route path="preparation" element={<InProgressPage />} />
        <Route path="shipments/orders/:id" element={<Shipping />} />
        <Route path="products" element={<Products />} />
        <Route path="products/new" element={<NewProduct />} />
        <Route path="products/:id" element={<Product />} />
        <Route path="stock/receipts/new" element={<NewReceipt />} />
        <Route path="stock/low" element={<LowStockPage />} />
        <Route path="categories" element={<Categories />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

/** The emailed link works signed in or not; the "check your mail" notice needs the unverified account. */
function VerifyEmailRoute() {
  const location = useLocation()
  if (new URLSearchParams(location.search).has('token')) return <VerifyEmailPage />
  return <Gate allowed={['/verify-email']}>{() => <VerifyEmailPage />}</Gate>
}
