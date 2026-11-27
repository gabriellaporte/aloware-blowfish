import { Check, ChevronDown, Pause, Play } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { voiceName, voicePreviewUrl, type SpeechOption, type SpeechProviderName } from './api'

export interface VoiceChoice {
  speech: SpeechProviderName
  voice: string
}

interface Props {
  id: string
  speech: SpeechOption[]
  value: VoiceChoice
  onChange: (choice: VoiceChoice) => void
}

const keyOf = ({ speech, voice }: VoiceChoice) => `${speech}-${voice}`
const sameVoice = (a: VoiceChoice | undefined, b: VoiceChoice) => a !== undefined && keyOf(a) === keyOf(b)

// A combobox: type to filter the voices of every provider, pick one with the mouse or the arrow keys.
export function VoicePicker({ id, speech, value, onChange }: Props) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<VoiceChoice>()
  const preview = useVoicePreview()

  const groups = speech
    .map((provider) => ({
      provider,
      voices: provider.voices.filter((voice) => `${voice} ${provider.label}`.toLowerCase().includes(query.trim().toLowerCase())),
    }))
    .filter((group) => group.voices.length > 0)
  const choices = groups.flatMap(({ provider, voices }) => (provider.configured ? voices.map((voice) => ({ speech: provider.name, voice })) : []))
  const current = choices.find((choice) => sameVoice(active, choice)) ?? choices[0]
  const optionId = (choice: VoiceChoice) => `${listId}-${keyOf(choice)}`

  useEffect(() => {
    if (open && current) document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' })
  })

  const openList = () => {
    setQuery('')
    setActive(value)
    setOpen(true)
  }

  const choose = (choice: VoiceChoice) => {
    onChange(choice)
    setOpen(false)
  }

  const move = (step: number) => {
    const index = choices.findIndex((choice) => sameVoice(current, choice))
    setActive(choices[(index + step + choices.length) % choices.length])
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (open) move(event.key === 'ArrowDown' ? 1 : -1)
      else openList()
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (current) choose(current)
    } else if (event.key === 'Escape' && open) {
      // Closes only the list, not a dialog around it.
      event.preventDefault()
      setOpen(false)
    }
  }

  const label = (choice: VoiceChoice) => `${voiceName(choice.voice)} · ${speech.find((provider) => provider.name === choice.speech)?.label}`
  const previewed = open && current ? current : value
  const previewLabel = `${preview.isPlaying(previewed) ? 'Stop' : 'Play'} a sample of ${voiceName(previewed.voice)}`

  return (
    <div className="voice-picker">
      <div className="voice-field">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && current ? optionId(current) : undefined}
          autoComplete="off"
          placeholder="Search voices"
          value={open ? query : label(value)}
          onChange={(event) => {
            // While closed the field shows the chosen voice, so only the newly typed text starts the search.
            const typed = event.nativeEvent instanceof InputEvent ? (event.nativeEvent.data ?? '') : ''
            setQuery(open ? event.target.value : typed)
            setActive(undefined)
            setOpen(true)
          }}
          onClick={() => !open && openList()}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        <ChevronDown aria-hidden="true" size={18} />
        {open && (
          <div id={listId} role="listbox" className="voice-list">
            {groups.map(({ provider, voices }) => (
              <div key={provider.name} role="group" aria-label={provider.label}>
                <div className="voice-group" aria-hidden="true">
                  {provider.label}
                  {!provider.configured && <small>Add its keys to .env to use it</small>}
                </div>
                {voices.map((voice) => {
                  const choice = { speech: provider.name, voice }
                  return (
                    <div
                      key={voice}
                      id={optionId(choice)}
                      role="option"
                      aria-selected={sameVoice(value, choice)}
                      aria-disabled={!provider.configured}
                      data-active={sameVoice(current, choice)}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => provider.configured && setActive(choice)}
                      onClick={() => provider.configured && choose(choice)}
                    >
                      {/* Keyboard users preview with the button beside the field, which plays the highlighted voice. */}
                      <span
                        className="voice-play"
                        aria-hidden="true"
                        onClick={(event) => {
                          event.stopPropagation()
                          preview.toggle(choice)
                        }}
                      >
                        {preview.isPlaying(choice) ? <Pause size={14} /> : <Play size={14} />}
                      </span>
                      {voiceName(voice)}
                      {sameVoice(value, choice) && <Check aria-hidden="true" size={16} />}
                    </div>
                  )
                })}
              </div>
            ))}
            {groups.length === 0 && <p className="voice-empty">No voice matches “{query}”.</p>}
          </div>
        )}
      </div>
      <button
        type="button"
        className="secondary icon-button"
        aria-label={previewLabel}
        data-tooltip={previewLabel}
        onMouseDown={(event) => open && event.preventDefault()}
        onClick={() => preview.toggle(previewed)}
      >
        {preview.isPlaying(previewed) ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </div>
  )
}

// One sample at a time; it stops when the picker goes away.
function useVoicePreview() {
  const [playing, setPlaying] = useState<VoiceChoice>()
  const player = useRef<HTMLAudioElement>(null)

  useEffect(() => () => player.current?.pause(), [])

  const toggle = (choice: VoiceChoice) => {
    player.current?.pause()
    if (sameVoice(playing, choice)) {
      setPlaying(undefined)
      return
    }
    const audio = new Audio(voicePreviewUrl(choice.speech, choice.voice))
    audio.onended = () => setPlaying(undefined)
    player.current = audio
    setPlaying(choice)
    void audio.play()
  }

  return { toggle, isPlaying: (choice: VoiceChoice) => sameVoice(playing, choice) }
}
