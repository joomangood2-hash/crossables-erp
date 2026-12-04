import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { ToastProvider } from './components/ui'
import Layout from './components/Layout'
import Login from './pages/Login'
import SaleEntry from './pages/SaleEntry'
import SalesList from './pages/SalesList'
import Receivables from './pages/Receivables'
import { StockMoves, StockStatus } from './pages/Stock'
import { PurchaseEntry, PurchasesList } from './pages/Purchases'
import { Customers, Employees, Items } from './pages/Masters'
import { Dashboard, Reports } from './pages/Reports'
import { MyInfo, Users } from './pages/Users'

function Gate() {
  const { session, profile, loading } = useAuth()
  if (loading) return <div className="empty">불러오는 중…</div>
  if (!session) return <Login />
  if (!profile) return <div className="empty">계정 정보를 불러오는 중…</div>
  if (!profile.active) return <Login inactive />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="sales" element={<SalesList />} />
        <Route path="sales/new" element={<SaleEntry />} />
        <Route path="sales/:id" element={<SaleEntry />} />
        <Route path="receivables" element={<Receivables />} />
        <Route path="stock" element={<StockStatus />} />
        <Route path="stock/moves" element={<StockMoves />} />
        <Route path="purchases" element={<PurchasesList />} />
        <Route path="purchases/new" element={<PurchaseEntry />} />
        <Route path="purchases/:id" element={<PurchaseEntry />} />
        <Route path="reports" element={<Reports />} />
        <Route path="items" element={<Items />} />
        <Route path="customers" element={<Customers />} />
        <Route path="employees" element={<Employees />} />
        <Route path="admin/users" element={<Users />} />
        <Route path="me" element={<MyInfo />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <AuthProvider><Gate /></AuthProvider>
      </ToastProvider>
    </HashRouter>
  )
}
