import { createBrowserRouter, Navigate, Outlet, RouterProvider } from "react-router-dom";
import AuthProvider from "./auth/AuthProvider.jsx";
import RequireArea from "./auth/RequireArea.jsx";
import Layout from "./components/Layout.jsx";
import AdminLayout from "./components/AdminLayout.jsx";
import HomePage from "./pages/HomePage.jsx";
import MoviesPage from "./pages/MoviesPage.jsx";
import MovieDetailPage from "./pages/MovieDetailPage.jsx";
import ScreeningPage from "./pages/ScreeningPage.jsx";
import CheckoutPage from "./pages/CheckoutPage.jsx";
import StaffLoginPage from "./pages/StaffLoginPage.jsx";
import StaffLoginLinksPage from "./pages/StaffLoginLinksPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import SignUpPage from "./pages/SignUpPage.jsx";
import MyBookingsPage from "./pages/MyBookingsPage.jsx";
import PrivateScreeningPage from "./pages/PrivateScreeningPage.jsx";
import CashierPage from "./pages/CashierPage.jsx";
import AdminMoviesPage from "./pages/AdminMoviesPage.jsx";
import AdminMovieFormPage from "./pages/AdminMovieFormPage.jsx";
import AdminScreeningsPage from "./pages/AdminScreeningsPage.jsx";
import AdminScreeningFormPage from "./pages/AdminScreeningFormPage.jsx";
import AdminCashiersPage from "./pages/AdminCashiersPage.jsx";
import AdminCashierFormPage from "./pages/AdminCashierFormPage.jsx";
import AdminHallsPage from "./pages/AdminHallsPage.jsx";
import AdminHallSeatsPage from "./pages/AdminHallSeatsPage.jsx";
import AdminCompanyRequestsPage from "./pages/AdminCompanyRequestsPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

const router = createBrowserRouter([
  {
    element: (
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    ),
    children: [
      {
        element: <Layout />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/movies", element: <MoviesPage /> },
          { path: "/movies/:id", element: <MovieDetailPage /> },
          { path: "/screenings/:id", element: <ScreeningPage /> },
          { path: "/checkout/:reference", element: <CheckoutPage /> },
          { path: "/login", element: <LoginPage /> },
          { path: "/signup", element: <SignUpPage /> },
          { path: "/private-screening", element: <PrivateScreeningPage /> },
          {
            path: "/my-bookings",
            element: (
              <RequireArea area="customer">
                <MyBookingsPage />
              </RequireArea>
            ),
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      // Staff login pages stand outside the customer layout.
      { path: "/staff/login", element: <StaffLoginLinksPage /> },
      { path: "/cashier/login", element: <StaffLoginPage area="cashier" title="Cashier login" /> },
      { path: "/admin/login", element: <StaffLoginPage area="admin" title="Admin login" /> },
      {
        path: "/cashier",
        element: (
          <RequireArea area="cashier">
            <CashierPage />
          </RequireArea>
        ),
      },
      {
        path: "/admin",
        element: (
          <RequireArea area="admin">
            <AdminLayout />
          </RequireArea>
        ),
        children: [
          { index: true, element: <Navigate to="screenings" replace /> },
          { path: "movies", element: <AdminMoviesPage /> },
          { path: "movies/new", element: <AdminMovieFormPage /> },
          { path: "movies/:id", element: <AdminMovieFormPage /> },
          { path: "screenings", element: <AdminScreeningsPage /> },
          { path: "screenings/new", element: <AdminScreeningFormPage /> },
          { path: "screenings/:id", element: <AdminScreeningFormPage /> },
          { path: "halls", element: <AdminHallsPage /> },
          { path: "halls/:id", element: <AdminHallSeatsPage /> },
          { path: "cashiers", element: <AdminCashiersPage /> },
          { path: "cashiers/new", element: <AdminCashierFormPage /> },
          { path: "cashiers/:id", element: <AdminCashierFormPage /> },
          { path: "company-requests", element: <AdminCompanyRequestsPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);

function App() {
  return <RouterProvider router={router} />;
}

export default App;
