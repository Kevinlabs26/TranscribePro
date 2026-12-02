"""Play a synthetic WAV and check only that player's audio for 20 seconds.

Run with the embedded Python: scripts/check-process-audio.py <synthetic.wav>
No microphone or system-wide capture is used.
"""
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.audio_capture import ProcessAudioCapture


def main():
    source = Path(sys.argv[1]).resolve()
    assert source.is_file(), source
    player_code = """
import sys,time,numpy as np,soundfile as sf,sounddevice as sd
audio,rate=sf.read(sys.argv[1],dtype='float32',always_2d=True)
audio=np.tile(audio,(int(np.ceil(22*rate/len(audio))),1))[:22*rate]
time.sleep(2)
sd.play(audio,rate)
sd.wait()
"""
    chunks = []
    started = time.monotonic()
    player = subprocess.Popen(
        [sys.executable, '-c', player_code, str(source)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )
    capture = ProcessAudioCapture(process_id=player.pid, sample_rate=16000)
    capture.add_callback(lambda data: chunks.append((time.monotonic() - started, data.copy())))
    try:
        capture.start()
        time.sleep(20)
        if player.poll() not in (None, 0):
            raise RuntimeError(player.communicate()[1].decode(errors='replace'))
    finally:
        capture.stop()
        if player.poll() is None:
            player.terminate()
        player.communicate(timeout=5)
    assert chunks, 'No process audio received'
    late = [data for at, data in chunks if at > 12]
    assert late, 'Capture stopped before 12 seconds'
    audio = np.concatenate([data for _, data in chunks])
    assert np.max(np.abs(audio)) > 0.01, 'Only silence captured'
    assert np.max(np.abs(np.concatenate(late))) > 0.01, 'Only silence after 12 seconds'
    output = source.with_name('process-capture.wav')
    sf.write(output, audio, 16000)
    print(f'PASS: {len(chunks)} chunks, {len(audio)/16000:.1f}s captured; speech after 12s; {output.name}')


if __name__ == '__main__':
    main()
