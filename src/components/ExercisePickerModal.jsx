import { useState, useMemo } from 'react'
import { searchExerciseDataset } from '../data/exercise-catalog'

const BODY_PARTS = ['All Focus', 'chest', 'back', 'upper legs', 'lower legs', 'waist', 'upper arms', 'lower arms', 'shoulders', 'cardio', 'neck']
const EQUIPMENTS = ['All Equipment', 'body weight', 'dumbbell', 'barbell', 'cable', 'lever machine', 'smith machine', 'kettlebell', 'band', 'medicine ball']

export default function ExercisePickerModal({ isOpen, onClose, onSelect, title = 'Add Exercise' }) {
  const [search, setSearch] = useState('')
  const [focus, setFocus] = useState('All Focus')
  const [equipment, setEquipment] = useState('All Equipment')
  const [page, setPage] = useState(0)
  const pageSize = 20

  const results = useMemo(() => {
    if (!isOpen) return { items: [], total: 0 }
    return searchExerciseDataset({
      query: search,
      focus: focus === 'All Focus' ? '' : focus,
      equipment: equipment === 'All Equipment' ? '' : equipment,
      limit: pageSize,
      offset: page * pageSize,
    })
  }, [isOpen, search, focus, equipment, page])

  if (!isOpen) return null

  const totalPages = Math.ceil(results.total / pageSize)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-cyan-100/15 bg-[#0a1120] p-4 text-white shadow-2xl sm:p-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 id="modal-title" className="text-lg font-bold sm:text-xl">{title}</h3>
            <p className="mt-0.5 text-xs text-gray-400">Search from ~1,324 movements in the exercise catalog</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 p-2 text-gray-400 hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {/* Filter Controls */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            className="input min-h-10 text-sm"
            placeholder="Search exercises (e.g. bench, squat)..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0) }}
            autoFocus
          />
          <select
            className="input min-h-10 text-sm capitalize"
            value={focus}
            onChange={(e) => { setFocus(e.target.value); setPage(0) }}
          >
            {BODY_PARTS.map((bp) => (
              <option key={bp} value={bp}>{bp}</option>
            ))}
          </select>
          <select
            className="input min-h-10 text-sm capitalize"
            value={equipment}
            onChange={(e) => { setEquipment(e.target.value); setPage(0) }}
          >
            {EQUIPMENTS.map((eq) => (
              <option key={eq} value={eq}>{eq}</option>
            ))}
          </select>
        </div>

        {/* Results Count */}
        <div className="my-2 flex items-center justify-between text-xs text-gray-400">
          <span>Found {results.total} exercises</span>
          {totalPages > 1 && (
            <span>Page {page + 1} of {totalPages}</span>
          )}
        </div>

        {/* List */}
        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          {results.items.length === 0 ? (
            <div className="empty-state py-8 text-center text-sm text-gray-400">
              No matching exercises found. Try a different search term or filter.
            </div>
          ) : (
            results.items.map((ex) => (
              <div
                key={ex.id}
                className="group flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.03] p-3 transition hover:border-cyan-200/30 hover:bg-white/[0.07]"
              >
                <div className="min-w-0 pr-3">
                  <p className="truncate text-sm font-semibold capitalize text-gray-100 group-hover:text-cyan-200">
                    {ex.name}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-400 capitalize">
                    {ex.bodyPart} · {ex.equipment} · #{ex.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { onSelect(ex); onClose() }}
                  className="btn shrink-0 min-h-9 px-3 text-xs"
                >
                  Select
                </button>
              </div>
            ))
          )}
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
            <button
              type="button"
              className="btn-ghost min-h-9 px-3 text-xs"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              ← Previous
            </button>
            <span className="text-xs text-gray-400">
              {page * pageSize + 1}–{Math.min((page + 1) * pageSize, results.total)} of {results.total}
            </span>
            <button
              type="button"
              className="btn-ghost min-h-9 px-3 text-xs"
              disabled={page >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
