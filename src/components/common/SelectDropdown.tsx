import * as Select from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import './SelectDropdown.css'

const EMPTY_VALUE_SENTINEL = '__FINTRACK_EMPTY__'

export interface SelectDropdownOption {
  value: string
  label: string
}

interface SelectDropdownProps {
  value: string
  onChange: (value: string) => void
  options: SelectDropdownOption[]
  ariaLabel: string
  className?: string
}

export default function SelectDropdown({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: SelectDropdownProps) {
  const internalValue = value === '' ? EMPTY_VALUE_SENTINEL : value

  return (
    <Select.Root
      value={internalValue}
      onValueChange={(next) => onChange(next === EMPTY_VALUE_SENTINEL ? '' : next)}
    >
      <Select.Trigger className={cn('sd-trigger', className)} aria-label={ariaLabel}>
        <Select.Value />
        <Select.Icon className="sd-icon">
          <ChevronDown size={13} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="sd-content" position="popper" sideOffset={6} align="end">
          <Select.Viewport className="sd-viewport">
            {options.map((opt) => {
              const optValue = opt.value === '' ? EMPTY_VALUE_SENTINEL : opt.value
              return (
                <Select.Item key={optValue} value={optValue} className="sd-item">
                  <Select.ItemText>{opt.label}</Select.ItemText>
                  <Select.ItemIndicator className="sd-item-check">
                    <Check size={13} />
                  </Select.ItemIndicator>
                </Select.Item>
              )
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}
