import { BrowserRouter, Route, Routes } from 'react-router'
import { HomePage } from '@/features/shell/home-page'

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
      </Routes>
    </BrowserRouter>
  )
}
