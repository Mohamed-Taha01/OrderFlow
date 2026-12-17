import { useEffect } from 'react'

/**
 * Makes room at the page's end for a bar fixed at the bottom of the screen
 * below `until` (Tailwind's md or lg), so it never covers the footer. The
 * padding itself is in index.css. Shared by the product page and the cart.
 */
export function useBottomBarSpace(active: boolean, until: 'md' | 'lg') {
  useEffect(() => {
    if (!active) return
    const name = `bottom-bar-${until}`
    document.documentElement.classList.add(name)
    return () => document.documentElement.classList.remove(name)
  }, [active, until])
}
