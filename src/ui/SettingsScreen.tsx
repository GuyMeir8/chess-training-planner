// Settings (SPEC.md §6): training types, special case sessions, chess.com, session
// frame and notes, the number settings, and backup.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { Block, TrainingType } from '../core/types'
import { db } from '../db/db'
import { deleteUnusedType, reorderTypes, setArchived, updateType, usedTypeIds } from '../db/repo'
import type { TypeDraft } from '../db/repo'
import { totalMinutes } from '../lib/blocks'
import { askConfirm } from '../lib/confirm'
import { AddTypeScreen } from './AddTypeScreen'
import { BackupCard } from './BackupCard'
import { GeneralSettings } from './GeneralSettings'
import { SyncCard } from './SyncCard'
import { SortableList } from './SortableList'
import { BlocksEditor, TextListEditor } from './editors'
import { WeightControls } from './WeightControls'

type Editing =
  | null
  | { kind: 'type'; id: string }
  | { kind: 'add' }
  | { kind: 'restore'; id: string }
  | { kind: 'rapid' }
  | { kind: 'deepAnalysis' }
  | { kind: 'frame' }

export function SettingsScreen() {
  const [editing, setEditing] = useState<Editing>(null)
  const types = useLiveQuery(() => db.trainingTypes.orderBy('order').toArray(), [])
  // Re-read whenever sessions or types change, so the Delete button stays correct.
  const used = useLiveQuery(() => usedTypeIds(db), [])
  // Each screen change starts at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [editing])

  if (!types || !used) return <p className="muted">Loading…</p>
  const close = () => setEditing(null)

  if (editing?.kind === 'type') {
    const existing = types.find((t) => t.id === editing.id)
    if (existing) return <TypeEditor existing={existing} onClose={close} />
  }
  if (editing?.kind === 'add') return <AddTypeScreen onClose={close} />
  if (editing?.kind === 'restore') {
    const existing = types.find((t) => t.id === editing.id)
    if (existing) return <AddTypeScreen existing={existing} onClose={close} />
  }
  if (editing?.kind === 'rapid' || editing?.kind === 'deepAnalysis') return <BuiltInEditor which={editing.kind} onClose={close} />
  if (editing?.kind === 'frame') return <FrameEditor onClose={close} />

  const active = types.filter((t) => !t.archived)
  const archived = types.filter((t) => t.archived)

  const remove = async (t: TrainingType) => {
    const ok = await askConfirm({
      title: `Delete "${t.name}"?`,
      message: 'It has never been used, so nothing else is lost.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    await deleteUnusedType(db, t.id)
  }

  return (
    <>
      <h1>Settings</h1>

      <h2>Training Types</h2>
      <p className="small muted">
        Hold a type, then drag it to reorder. The order is used as the last tiebreak when two sessions are equally due.
      </p>
      <div className="card">
        <SortableList
          items={active}
          getId={(t) => t.id}
          onReorder={(ids) => void reorderTypes(db, ids)}
          renderItem={(t) => (
            <div className="list-item">
              <span className="drag-handle" aria-hidden>
                ⋮⋮
              </span>
              <div className="grow">
                <div>{t.name}</div>
                <div className="small muted">
                  {totalMinutes(t.blocks)} min · base weight {t.baseWeight}
                </div>
              </div>
              <button onClick={() => setEditing({ kind: 'type', id: t.id })}>Edit</button>
            </div>
          )}
        />
        {active.length === 0 && <p className="muted">No active types. Every session will be Rapid.</p>}
      </div>
      <button className="primary" onClick={() => setEditing({ kind: 'add' })}>
        + Add Type
      </button>

      {archived.length > 0 && (
        <>
          <h2>Archived Types</h2>
          <p className="small muted">Not scheduled. Their history is kept.</p>
          <div className="card">
            {archived.map((t) => (
              <div className="list-item" key={t.id}>
                <span className="grow">{t.name}</span>
                {!used.has(t.id) && (
                  <button className="danger" onClick={() => remove(t)}>
                    Delete
                  </button>
                )}
                <button onClick={() => setEditing({ kind: 'restore', id: t.id })}>Restore</button>
              </div>
            ))}
          </div>
        </>
      )}

      <h2>Special Case Sessions</h2>
      <div className="card">
        <div className="list-item">
          <span className="grow">Rapid</span>
          <button onClick={() => setEditing({ kind: 'rapid' })}>Edit</button>
        </div>
        <div className="list-item">
          <span className="grow">Deep Analysis</span>
          <button onClick={() => setEditing({ kind: 'deepAnalysis' })}>Edit</button>
        </div>
      </div>

      <h2>chess.com</h2>
      <ChessComUsername />

      <h2>Session Frame and General Notes</h2>
      <div className="card">
        <div className="list-item">
          <div className="grow">
            <div>Start, end and general notes</div>
            <div className="small muted">Shown around every session on Today.</div>
          </div>
          <button onClick={() => setEditing({ kind: 'frame' })}>Edit</button>
        </div>
      </div>

      <h2>Weights and Scheduling</h2>
      <GeneralSettings />

      <h2>Sync</h2>
      <SyncCard />

      <h2>Backup</h2>
      <BackupCard />

      <p className="small muted" style={{ textAlign: 'center' }}>Chess Training Planner {__APP_VERSION__}</p>
    </>
  )
}

function TypeEditor({ existing, onClose }: { existing: TrainingType; onClose: () => void }) {
  const [draft, setDraft] = useState<TypeDraft>({
    name: existing.name,
    blocks: existing.blocks,
    triggers: existing.triggers,
    description: existing.description,
    baseWeight: existing.baseWeight,
  })
  const [baseText, setBaseText] = useState(String(draft.baseWeight))
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<TypeDraft>) => setDraft({ ...draft, ...patch })

  const save = async () => {
    const base = Number(baseText.replace(',', '.'))
    if (!draft.name.trim()) return setError('Give the type a name.')
    if (baseText.trim() === '' || !Number.isFinite(base)) return setError('Base weight must be a number.')
    const final = { ...draft, baseWeight: base }
    await updateType(db, existing.id, final)
    onClose()
  }

  const archive = async () => {
    const ok = await askConfirm({
      title: `Archive "${existing.name}"?`,
      message: 'It stops being scheduled. Its history is kept and you can restore it.',
      confirmLabel: 'Archive',
    })
    if (!ok) return
    await setArchived(db, existing.id, true)
    onClose()
  }

  return (
    <>
      <h1>Edit {existing.name}</h1>
      <div className="card">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="field">
          <label>Blocks</label>
          <BlocksEditor blocks={draft.blocks} onChange={(blocks: Block[]) => set({ blocks })} />
        </div>
        <div className="field">
          <label>Comes up when</label>
          <TextListEditor items={draft.triggers} onChange={(triggers) => set({ triggers })} placeholder="e.g. Failed to see a winning tactic" addLabel="+ Add Trigger" />
        </div>
        <div className="field">
          <label htmlFor="desc">Description (optional)</label>
          <textarea id="desc" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="base">Base weight</label>
          <input id="base" className="num" inputMode="decimal" value={baseText} onChange={(e) => setBaseText(e.target.value)} />
          <div className="small muted">Permanent, never decays. Scheduled only if the total weight is at least the threshold.</div>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button data-back onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>
            Save
          </button>
          <button className="danger wide" onClick={archive}>
            Archive
          </button>
        </div>
      </div>

      <h2>Weight</h2>
      <div className="card">
        <WeightControls typeId={existing.id} showBase={false} />
        <p className="small muted">Change the base weight with the field above.</p>
      </div>
    </>
  )
}

function BuiltInEditor({ which, onClose }: { which: 'rapid' | 'deepAnalysis'; onClose: () => void }) {
  const config = useLiveQuery(() => db.getConfig(which), [which])
  if (!config) return <p className="muted">Loading…</p>
  return <BuiltInForm which={which} initialBlocks={config.blocks} initialDescription={config.description} onClose={onClose} />
}

function BuiltInForm({
  which,
  initialBlocks,
  initialDescription,
  onClose,
}: {
  which: 'rapid' | 'deepAnalysis'
  initialBlocks: Block[]
  initialDescription: string
  onClose: () => void
}) {
  const [blocks, setBlocks] = useState(initialBlocks)
  const [description, setDescription] = useState(initialDescription)
  const save = async () => {
    const clean = blocks
      .map((b) => ({ minutes: Math.max(0, Math.round(b.minutes || 0)), activity: b.activity.trim() }))
      .filter((b) => b.activity !== '' || b.minutes > 0)
    await db.setConfig(which, { blocks: clean, description: description.trim() })
    onClose()
  }
  return (
    <>
      <h1>Edit {which === 'rapid' ? 'Rapid' : 'Deep Analysis'}</h1>
      <div className="card">
        <div className="field">
          <label>Blocks</label>
          <BlocksEditor blocks={blocks} onChange={setBlocks} />
        </div>
        <div className="field">
          <label htmlFor="desc">Description (optional)</label>
          <textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="actions">
          <button data-back onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </>
  )
}

function FrameEditor({ onClose }: { onClose: () => void }) {
  const frame = useLiveQuery(() => db.getConfig('frame'), [])
  if (!frame) return <p className="muted">Loading…</p>
  return <FrameForm initial={frame} onClose={onClose} />
}

function FrameForm({ initial, onClose }: { initial: { start: string; end: string; generalNotes: string }; onClose: () => void }) {
  const [frame, setFrame] = useState(initial)
  const save = async () => {
    await db.setConfig('frame', { start: frame.start.trim(), end: frame.end.trim(), generalNotes: frame.generalNotes.trim() })
    onClose()
  }
  return (
    <>
      <h1>Session Frame and Notes</h1>
      <div className="card">
        <div className="field">
          <label htmlFor="start">Start of every session</label>
          <textarea id="start" value={frame.start} onChange={(e) => setFrame({ ...frame, start: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="end">End of every session</label>
          <textarea id="end" value={frame.end} onChange={(e) => setFrame({ ...frame, end: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="notes">General notes</label>
          <textarea id="notes" value={frame.generalNotes} onChange={(e) => setFrame({ ...frame, generalNotes: e.target.value })} />
        </div>
        <div className="actions">
          <button data-back onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </>
  )
}

/** chess.com username (§6): enables Recent Games on the Rapid Done screen (§3.6). */
function ChessComUsername() {
  const settings = useLiveQuery(() => db.getConfig('settings'), [])
  const [text, setText] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  if (!settings) return null
  const value = text ?? settings.chessComUsername ?? ''
  const changed = value.trim() !== (settings.chessComUsername ?? '')

  const save = async () => {
    const latest = (await db.getConfig('settings')) ?? settings
    const username = value.trim()
    await db.setConfig('settings', { ...latest, chessComUsername: username || undefined })
    setText(null)
    setSaved(true)
  }

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="chesscom-user">Username (optional)</label>
        <input
          id="chesscom-user"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            setText(e.target.value)
            setSaved(false)
          }}
        />
      </div>
      <p className="small muted">Lets the Rapid Done screen list your recent rapid games. Read-only: no password, nothing is posted.</p>
      <div className="row" style={{ gap: 8 }}>
        <button className="primary" disabled={!changed} onClick={save}>
          Save
        </button>
        {saved && !changed && <span className="small muted">Saved.</span>}
      </div>
    </div>
  )
}
