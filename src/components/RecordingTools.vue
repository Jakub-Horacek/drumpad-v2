<template>
  <section class="rec-tools" aria-label="Recording tools">
    <button
      type="button"
      class="rec-tools__btn"
      :disabled="!store.isAudioReady"
      title="Tap repeatedly to set the metronome tempo (T)"
      @click="store.tapTempo()"
    >
      Tap tempo
    </button>

    <button
      type="button"
      class="rec-tools__btn"
      :class="{ 'rec-tools__btn--on': store.isLooping }"
      :aria-pressed="store.isLooping"
      :disabled="!store.isAudioReady"
      title="Repeat the recording until you stop it"
      @click="store.toggleLooping()"
    >
      Loop
    </button>

    <button
      type="button"
      class="rec-tools__btn"
      :disabled="!hasRecording || isBusy"
      title="Download the recording as a WAV file"
      @click="onExport"
    >
      Export WAV
    </button>

    <button
      type="button"
      class="rec-tools__btn"
      :disabled="!hasRecording"
      title="Copy a link that opens this recording"
      @click="onShare"
    >
      Share link
    </button>

    <p class="rec-tools__status" role="status" aria-live="polite">{{ status }}</p>
  </section>
</template>

<script lang="ts">
import { computed, defineComponent, onUnmounted, ref } from 'vue'
import { useDrumpadStore } from '../stores/drumpadStore'
import type { ShareResult } from '../composables/useRecorder'

const SHARE_MESSAGES: Record<ShareResult, string> = {
  copied: 'Link copied to clipboard',
  empty: 'Record something first',
  'too-long': 'Recording is too long to share as a link',
  unavailable: 'Could not copy the link (clipboard blocked)',
}

/**
 * Secondary recording controls: tap tempo, loop toggle, WAV export and share link.
 * Kept out of the numpad grid so that layout stays a 1:1 mirror of a keyboard numpad.
 */
export default defineComponent({
  name: 'RecordingTools',
  setup() {
    const store = useDrumpadStore()
    const status = ref('')
    const isBusy = ref(false)
    let statusTimer: ReturnType<typeof setTimeout> | null = null

    const hasRecording = computed(() => store.recordedEvents.length > 0)

    function showStatus(message: string): void {
      status.value = message
      if (statusTimer !== null) clearTimeout(statusTimer)
      statusTimer = setTimeout(() => (status.value = ''), 3000)
    }

    async function onExport(): Promise<void> {
      isBusy.value = true
      try {
        const ok = await store.exportRecordingWav()
        showStatus(ok ? 'Exported drumpad-recording.wav' : 'Nothing to export')
      } catch (error) {
        console.error('WAV export failed:', error)
        showStatus('Export failed')
      } finally {
        isBusy.value = false
      }
    }

    async function onShare(): Promise<void> {
      showStatus(SHARE_MESSAGES[await store.shareRecording()])
    }

    onUnmounted(() => {
      if (statusTimer !== null) clearTimeout(statusTimer)
    })

    return { store, status, isBusy, hasRecording, onExport, onShare }
  },
})
</script>

<style scoped>
.rec-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  width: 100%;
  max-width: 500px;
}

.rec-tools__btn {
  padding: 0.4rem 0.8rem;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border: 1px solid var(--border-color);
  border-radius: 999px;
  font-family: var(--font-secondary);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.rec-tools__btn:hover:not(:disabled) {
  color: var(--text-primary);
  border-color: var(--accent-color);
}

.rec-tools__btn--on {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: white;
}

.rec-tools__btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.rec-tools__status {
  flex-basis: 100%;
  min-height: 1.1em;
  margin: 0;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

@media (max-width: 767px), (hover: none) and (pointer: coarse) {
  .rec-tools {
    gap: 0.35rem;
  }

  .rec-tools__btn {
    padding: 0.35rem 0.65rem;
  }

  .rec-tools__status {
    min-height: 0;
    font-size: 0.7rem;
  }
}
</style>
