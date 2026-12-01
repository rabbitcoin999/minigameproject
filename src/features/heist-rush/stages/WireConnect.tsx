'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useSound } from '@/lib/sound/sound-context'
import type { WireConnectState, WireConnectWire } from '../logic'
import {
  createWireConnectState,
  selectWire,
  resetWrongWires,
  calculateWireConnectResult,
} from '../logic'
import { PENALTIES, WIRE_COLORS } from '../constants'

interface WireConnectProps {
  onComplete: (result: { elapsedMs: number; penaltiesMs: number; success: boolean }) => void
}

export function WireConnect({ onComplete }: WireConnectProps) {
  const { play } = useSound()
  const [wires, setWires] = useState<WireConnectWire[]>([] as WireConnectWire[])
  const [state, setState] = useState<WireConnectState | null>(null)
  const [showPenalty, setShowPenalty] = useState(false)
  const [wrongPair, setWrongPair] = useState<{ left: number; right: number } | null>(null)
  const penaltyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const resetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const completedRef = useRef(false)

  // Initialize wires once
  useEffect(() => {
    const newWires = Array.from({ length: 4 }, (_, i) => ({
      id: i,
      color: WIRE_COLORS[i],
      leftPos: { x: 20, y: (i + 1) * 20 },
      rightPos: { x: 80, y: (i + 1) * 20 },
      connected: false,
    }))

    // Shuffle right positions
    const rightPositions = newWires.map((w) => w.rightPos)
    for (let i = rightPositions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[rightPositions[i], rightPositions[j]] = [rightPositions[j], rightPositions[i]]
    }
    newWires.forEach((wire, i) => {
      wire.rightPos = rightPositions[i]
    })

    setWires(newWires)
    setState(createWireConnectState(newWires))
  }, [])

  const handleWireClick = useCallback(
    (wireId: number, isLeft: boolean) => {
      if (!state || state.completed) return

      setState((prev) => {
        if (!prev) return prev
        const newState = selectWire(prev, wireId, isLeft)

        // Check if wrong match
        const prevSelectedLeft = prev.selectedLeftId
        if (!isLeft && prevSelectedLeft !== null) {
          const leftWire = prev.wires.find((w) => w.id === prevSelectedLeft)
          const rightWire = prev.wires.find((w) => w.id === wireId)
          if (leftWire && rightWire && leftWire.color !== rightWire.color) {
            play('error')
            setShowPenalty(true)
            setWrongPair({ left: prevSelectedLeft, right: wireId })
            if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
            penaltyTimeoutRef.current = setTimeout(() => setShowPenalty(false), 800)
            if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current)
            resetTimeoutRef.current = setTimeout(() => {
              setState((s) => (s ? resetWrongWires(s) : s))
              setWrongPair(null)
            }, 800)
          } else if (leftWire && rightWire && leftWire.color === rightWire.color) {
            play('click')
          }
        } else if (isLeft) {
          play('hover')
        }

        return newState
      })
    },
    [play, state]
  )

  const handleAutoComplete = useCallback(() => {
    if (state?.completed && !completedRef.current) {
      completedRef.current = true
      const result = calculateWireConnectResult(state)
      onComplete(result)
    }
  }, [state?.completed, onComplete])

  useEffect(() => {
    handleAutoComplete()
  }, [handleAutoComplete])

  useEffect(() => {
    return () => {
      if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
      if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current)
    }
  }, [])

  if (!state) return null

  const progress = state.wires.filter((w) => w.connected).length / state.wires.length
  const completedPairs = state.wires.filter((w) => w.connected).length

  return (
    <div
      ref={containerRef}
      className="flex flex-col items-center justify-center min-h-[400px] p-4 relative"
      tabIndex={0}
    >
      {/* Progress */}
      <div className="w-full max-w-md mb-6">
        <div className="flex justify-between text-sm text-dark-400 mb-2">
          <span>Pairs matched: {completedPairs} / {state.wires.length}</span>
          <span>Mistakes: {state.wrongAttempts}</span>
        </div>
        <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-primary-500 transition-all duration-300"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Wire Area */}
      <div className="relative w-full max-w-2xl h-80">
        <svg
          className="w-full h-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label="Wire connection puzzle"
        >
          <defs>
            <marker
              id="arrowhead"
              markerWidth="10"
              markerHeight="7"
              refX="9"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 10 3.5, 0 7" fill="currentColor" />
            </marker>
          </defs>

          {/* Wires */}
          {state.wires.map((wire) => {
            const leftX = wire.leftPos.x
            const leftY = wire.leftPos.y
            const rightX = wire.rightPos.x
            const rightY = wire.rightPos.y
            const midX = (leftX + rightX) / 2
            const curveY = leftY < rightY ? Math.max(leftY, rightY) + 5 : Math.min(leftY, rightY) - 5

            const isSelected = state.selectedLeftId === wire.id
            const isWrongLeft = wrongPair?.left === wire.id
            const isWrongRight = wrongPair?.right === wire.id
            const strokeColor = wire.connected
              ? wire.matchedWith !== undefined
                ? '#22c55e'
                : '#ef4444'
              : isSelected || isWrongLeft || isWrongRight
              ? '#f59e0b'
              : wire.color

            const strokeWidth = wire.connected || isSelected || isWrongLeft || isWrongRight ? 4 : 3
            const strokeDasharray = wire.connected ? 'none' : '8 4'

            return (
              <g key={wire.id}>
                <path
                  d={`M ${leftX} ${leftY} Q ${midX} ${curveY} ${rightX} ${rightY}`}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeDasharray={strokeDasharray}
                  fill="none"
                  style={{
                    filter: wire.connected ? 'drop-shadow(0 0 4px currentColor)' : 'none',
                    transition: 'all 0.2s ease',
                  }}
                  markerEnd={wire.connected ? 'url(#arrowhead)' : undefined}
                />
                {/* Left endpoint */}
                <circle
                  cx={leftX}
                  cy={leftY}
                  r={isSelected ? 10 : 8}
                  fill={wire.color}
                  stroke={isSelected ? '#fff' : '#1a1a2e'}
                  strokeWidth={isSelected ? 3 : 2}
                  style={{
                    filter: isSelected ? 'drop-shadow(0 0 8px currentColor)' : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onClick={() => handleWireClick(wire.id, true)}
                  onTouchStart={() => handleWireClick(wire.id, true)}
                />
                {/* Right endpoint */}
                <circle
                  cx={rightX}
                  cy={rightY}
                  r={isWrongRight ? 10 : 8}
                  fill={wire.color}
                  stroke={isWrongRight ? '#ef4444' : '#1a1a2e'}
                  strokeWidth={isWrongRight ? 3 : 2}
                  style={{
                    filter: isWrongRight ? 'drop-shadow(0 0 8px #ef4444)' : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onClick={() => handleWireClick(wire.id, false)}
                  onTouchStart={() => handleWireClick(wire.id, false)}
                />
              </g>
            )
          })}
        </svg>
      </div>

      {/* Penalty Feedback */}
      {showPenalty && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-red-400 text-xl font-bold animate-pulse pointer-events-none">
          +{PENALTIES.wireConnectWrong / 1000}s
        </div>
      )}

      {/* Instructions */}
      <p className="text-dark-500 text-sm mt-6 text-center px-4">
        Tap a left wire, then its matching color on the right
      </p>
    </div>
  )
}