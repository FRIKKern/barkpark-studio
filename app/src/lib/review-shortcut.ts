import {useEffect} from 'react'

/**
 * Ctrl+Alt+P's publish review (I6014): each press (`ask` counts them) opens the review, but
 * never while a review is already open. A press inside an open Schedule or Publish now review
 * bubbles to the pane; it must not replace that review with an ordinary Publish.
 */
export function useReviewShortcut(ask: number, open: boolean, canPublish: boolean, run: () => void) {
  useEffect(() => {
    if (ask && canPublish && !open) run()
  }, [ask])
}
