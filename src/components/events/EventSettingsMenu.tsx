import { useRef } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { CheckCircle2, Copy, Edit2, FileSpreadsheet, FileText, RotateCcw, Settings, Tag, Trash2 } from 'lucide-react'

interface EventSettingsMenuProps {
  isOngoing: boolean
  busy: boolean
  canExport: boolean
  onEdit: () => void
  onCategories: () => void
  onToggleStatus: () => void
  onDuplicate: () => void
  onExportExcel: () => void
  onExportCsv: () => void
  onDelete: () => void
}

export default function EventSettingsMenu({
  isOngoing, busy, canExport, onEdit, onCategories, onToggleStatus, onDuplicate, onExportExcel, onExportCsv, onDelete,
}: EventSettingsMenuProps) {
  // Run the action once the menu has closed, so a dialog it opens keeps the focus
  const pendingRef = useRef<(() => void) | null>(null)
  const pick = (action: () => void) => () => { pendingRef.current = action }

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="edp-settings-btn" aria-label="Event settings" disabled={busy}>
        <Settings size={16} /> <span className="edp-settings-label">Settings</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="edp-menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onCloseAutoFocus={(e) => {
            const action = pendingRef.current
            if (!action) return
            pendingRef.current = null
            e.preventDefault()
            action()
          }}
        >
          <Menu.Item className="edp-menu-item" onSelect={pick(onEdit)}>
            <Edit2 size={14} /> Edit details
          </Menu.Item>
          <Menu.Item className="edp-menu-item" onSelect={pick(onCategories)}>
            <Tag size={14} /> Manage categories
          </Menu.Item>
          <Menu.Item className="edp-menu-item" onSelect={pick(onToggleStatus)}>
            {isOngoing ? <CheckCircle2 size={14} /> : <RotateCcw size={14} />}
            {isOngoing ? 'Mark as past' : 'Reopen event'}
          </Menu.Item>
          <Menu.Item className="edp-menu-item" onSelect={pick(onDuplicate)}>
            <Copy size={14} /> Duplicate
          </Menu.Item>
          <Menu.Separator className="edp-menu-line" />
          <Menu.Item className="edp-menu-item" disabled={!canExport} onSelect={pick(onExportExcel)}>
            <FileSpreadsheet size={14} /> Export to Excel
          </Menu.Item>
          <Menu.Item className="edp-menu-item" disabled={!canExport} onSelect={pick(onExportCsv)}>
            <FileText size={14} /> Export to CSV
          </Menu.Item>
          <Menu.Separator className="edp-menu-line" />
          <Menu.Item className="edp-menu-item edp-menu-danger" onSelect={pick(onDelete)}>
            <Trash2 size={14} /> Delete event
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
