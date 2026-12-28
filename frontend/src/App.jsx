// src/App.jsx
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import { Toaster } from "tastie";
import "./styles/toast.css";
import { CartProvider } from "./context/CartContext";
import { OrderProvider } from "./context/OrderContext";
import { CustomerDialogProvider } from "./context/CustomerDialogContext";

import LandingPage from "./pages/LandingPage";
import BuildBentoPage from "./pages/BuildBentoPage";
import ProductList from "./pages/ProductList";
import ProductDetails from "./pages/ProductDetails";
import NavbarLayout from './components/NavbarLayout';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import PrivateRouter from './components/PrivateRouter';
import Login from './pages/Login';
import Signup from './pages/Signup';
import ForgotPassword from "./pages/ForgotPassword";
import SessionTimeout from "./components/SessionTimeout";

// Admin Page
import AdminOrdersPage from './pages/admin/AdminOrdersPage';
import AdminOrderDetailPage from './pages/admin/AdminOrderDetailPage';
import AdminDashboard from "./pages/admin/AdminDashboard";
import AdminProductList from "./pages/admin/AdminProductList";
import AdminProductCreate from "./pages/admin/AdminProductCreate";
import AdminProductDetailPage from "./pages/admin/AdminProductDetailPage";
import AdminProductEdit from "./pages/admin/AdminProductEdit";
import AdminSupportPage from "./pages/admin/AdminSupportPage";
import AdminInventorySettings from "./pages/admin/AdminInventorySettings";
import AdminInventoryPage from "./pages/admin/AdminInventoryPage";

// Customer Page
import CustomerProfile from "./pages/customer/CustomerProfile";
import CustomerProfileUpdate from "./pages/customer/CustomerProfileUpdate";
import CustomerOrdersPage from "./pages/customer/CustomerOrdersPage";
import CustomerOrderDetailPage from "./pages/customer/CustomerOrderDetailPage";
import CustomerSupportPage from "./pages/customer/CustomerSupportPage";

// Chat
import { UnreadProvider } from "./context/UnreadContext";
import useOrderStatusNotifications, { NotificationContext } from "./hooks/useOrderStatusNotifications";

function OrderNotifications({ children }) {
  const notifications = useOrderStatusNotifications();
  return <NotificationContext.Provider value={notifications}>{children}</NotificationContext.Provider>;
}

function App() {
  return (
    <CustomerDialogProvider>
      <CartProvider>
        <OrderProvider>
          <UnreadProvider>
            <Router>
              <SessionTimeout />
              <div id="toast-layer" className="relative z-[1000000]">
                <Toaster position="bottom-right" fill="#fcf8ee" duration={6000}
                  offset={{ right: "var(--toast-gap)", left: "var(--toast-gap)", bottom: "var(--toast-bottom, var(--toast-gap))" }} />
              </div>
              <OrderNotifications>
              <Routes>
              <Route path="/" element={<LandingPage />} />

              <Route element={<NavbarLayout />}>
                <Route path="/products" element={<ProductList />} />
                <Route path="/product/:id" element={<ProductDetails />} />

                <Route element={<PrivateRouter />}>
                  <Route path="/build" element={<BuildBentoPage />} />
                  <Route path="/checkout" element={<CheckoutPage />} />
                  <Route path="/profile" element={<CustomerProfile />} />
                  <Route path="/profile/edit" element={<CustomerProfileUpdate />} />
                  <Route path="/orders" element={<CustomerOrdersPage />} />
                  <Route path="/orders/:id" element={<CustomerOrderDetailPage />} />
                  <Route path="/support" element={<CustomerSupportPage />} />
                </Route>

                <Route element={<PrivateRouter adminOnly={true} />}>
                  <Route path="/admin" element={<AdminDashboard />} />
                  <Route path="/admin/orders" element={<AdminOrdersPage />} />
                  <Route path="/admin/orders/:id" element={<AdminOrderDetailPage />} />
                  <Route path="/admin/products" element={<AdminProductList />} />
                  <Route path="/admin/products/create" element={<AdminProductCreate />} />
                  <Route path="/admin/products/:id" element={<AdminProductDetailPage />} />
                  <Route path="/admin/products/:id/edit" element={<AdminProductEdit />} />
                  <Route path="/admin/support" element={<AdminSupportPage />} />
                  <Route path="/admin/inventory" element={<AdminInventoryPage />} />
                  <Route path="/admin/inventory-settings" element={<AdminInventorySettings />} />
                </Route>

                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/cart" element={<CartPage />} />
              </Route>
              </Routes>
              </OrderNotifications>
            </Router>
          </UnreadProvider>
        </OrderProvider>
      </CartProvider>
    </CustomerDialogProvider>
  );
}

export default App;
