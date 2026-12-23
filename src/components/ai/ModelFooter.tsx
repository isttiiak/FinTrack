import { groqModelLabel } from './aiFormatting'

export function ModelFooter({ model }: { model: string }) {
  return <p className="aih-model-footer">via {groqModelLabel(model)}</p>
}
