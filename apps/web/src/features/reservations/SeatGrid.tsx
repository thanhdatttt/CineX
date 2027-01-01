import { formatVnd } from '../../shared/lib/money'
import { seatLabels } from '../home/catalogue'
import type { Seat } from './reservation-api'

const states = {
  AVAILABLE: 'Còn trống',
  SELECTED: 'Đang chọn',
  HELD: 'Đang giữ',
  BOOKED: 'Đã đặt',
}

function ChairIcon({ vip = false }: { vip?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 12V7a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v5M5 18v2m14-2v2M7 14v-2a2 2 0 0 0-4 0v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4a2 2 0 0 0-4 0v2Z" />
      {vip && <path d="m12 5.5 3.5 3.5-3.5 3.5L8.5 9Z" fill="currentColor" stroke="none" />}
    </svg>
  )
}

export function SeatGrid({ seats, selected, locked, onToggle }: {
  seats: Seat[]
  selected: string[]
  locked: boolean
  onToggle: (id: string) => void
}) {
  const rows = new Map<string, Seat[]>()
  const numbers = new Set<number>()
  for (const seat of seats) {
    const row = rows.get(seat.rowLabel)
    if (row) row.push(seat)
    else rows.set(seat.rowLabel, [seat])
    numbers.add(seat.seatNumber)
  }
  const columns = [...numbers].sort((a, b) => a - b)

  return (
    <>
      <div className="seat-screen" aria-hidden="true">Màn hình</div>
      <div className="seat-scroll" role="region" aria-label="Sơ đồ ghế, cuộn ngang khi cần" tabIndex={0}>
        <div className="seat-rows" style={{ gridTemplateColumns: `2rem repeat(${columns.length}, 2.75rem) 2rem` }}>
          {[...rows].map(([row, items]) => (
            <div className="seat-row" role="group" aria-label={`Hàng ${row}`} key={row}>
              <span className="seat-row-label" aria-hidden="true">{row}</span>
              {items.map((seat) => {
                const picked = selected.includes(seat.seatId)
                const state = picked ? 'SELECTED' : seat.status
                return (
                  <button
                    key={seat.seatId}
                    type="button"
                    className="seat-chair"
                    style={{ gridColumn: columns.indexOf(seat.seatNumber) + 2 }}
                    data-state={state}
                    data-seat-type={seat.seatType}
                    disabled={locked || seat.status !== 'AVAILABLE'}
                    aria-pressed={seat.status === 'AVAILABLE' ? picked : undefined}
                    aria-label={`Ghế ${row}${seat.seatNumber} · ${seatLabels[seat.seatType]} · ${states[state]} · ${formatVnd(seat.priceMinor)}`}
                    onClick={() => onToggle(seat.seatId)}
                  >
                    <ChairIcon vip={seat.seatType === 'VIP'} />
                    <span aria-hidden="true">{seat.seatNumber}</span>
                  </button>
                )
              })}
              <span className="seat-row-label" aria-hidden="true" style={{ gridColumn: columns.length + 2 }}>{row}</span>
            </div>
          ))}
        </div>
      </div>
      <ul className="seat-legend" aria-label="Chú thích loại ghế và trạng thái">
        {Object.entries(states).map(([state, label]) => (
          <li key={state}><span className="seat-chair" data-state={state}><ChairIcon /></span>{label}</li>
        ))}
        <li><span className="seat-chair" data-seat-type="VIP" data-state="AVAILABLE"><ChairIcon vip /></span>{seatLabels.VIP}</li>
      </ul>
    </>
  )
}
