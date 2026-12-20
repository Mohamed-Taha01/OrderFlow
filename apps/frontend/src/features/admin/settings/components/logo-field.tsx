import { IMAGE_RULES, type StoreSettings } from '@orderflow/shared'
import { ImagePlusIcon, Loader2Icon, Trash2Icon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { codeMessage, errorCode } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useRemoveLogo, useUploadLogo } from '../api'
import { settingsMessages } from '../messages'

/** The file is checked before it is sent; the server checks it again (research.md R4). */
function rejectLogo(file: File): 'wrongType' | 'tooLarge' | null {
  if (!(IMAGE_RULES.contentTypes as readonly string[]).includes(file.type)) return 'wrongType'
  if (file.size > IMAGE_RULES.maxBytes) return 'tooLarge'
  return null
}

/**
 * specs/012-release-candidate US1: the store's logo, uploaded and removed on
 * its own, apart from the identity form's save.
 */
export function LogoField({ settings }: { settings: StoreSettings }) {
  const locale = useUiStore((state) => state.locale)
  const t = settingsMessages(locale)
  const upload = useUploadLogo()
  const remove = useRemoveLogo()
  const input = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const [note, setNote] = useState<string | null>(null)
  const busy = upload.isPending || remove.isPending

  function choose(files: FileList | null) {
    const file = files?.[0]
    if (input.current) input.current.value = ''
    if (!file) return
    const why = rejectLogo(file)
    if (why) {
      setNote(t.logo[why])
      return
    }
    setNote(null)
    upload.mutate(file, {
      onError: (error) => {
        const code = errorCode(error)
        setNote(
          code === 'image_too_large'
            ? t.logo.tooLarge
            : code === 'image_type_invalid'
              ? t.logo.wrongType
              : code
                ? codeMessage(locale, code)
                : t.logo.failed,
        )
      },
    })
  }

  return (
    <div className="grid gap-2">
      <span className="text-sm font-medium" id={`${inputId}-label`}>
        {t.logo.label}
      </span>
      <div className="flex flex-wrap items-center gap-4">
        {settings.logoUrl ? (
          <img
            src={settings.logoUrl}
            alt={t.logo.label}
            className="size-16 rounded-xl border bg-background object-contain p-1"
          />
        ) : (
          <span
            className="flex size-16 items-center justify-center rounded-xl bg-primary text-2xl font-semibold text-primary-foreground"
            aria-hidden
          >
            {settings.name.trim().charAt(0).toUpperCase()}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={IMAGE_RULES.contentTypes.join(',')}
            className="sr-only"
            aria-labelledby={`${inputId}-label`}
            onChange={(event) => choose(event.target.files)}
            disabled={busy}
          />
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            {upload.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <ImagePlusIcon aria-hidden />}
            {upload.isPending ? t.logo.uploading : settings.logoUrl ? t.logo.replace : t.logo.upload}
          </Button>
          {settings.logoUrl ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t.logo.confirmRemove)) return
                setNote(null)
                remove.mutate(undefined, { onError: () => setNote(t.logo.failed) })
              }}
            >
              <Trash2Icon aria-hidden />
              {t.logo.remove}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t.logo.hint}</p>
      {note ? (
        <p className="text-sm text-destructive" role="alert">
          {note}
        </p>
      ) : null}
    </div>
  )
}
