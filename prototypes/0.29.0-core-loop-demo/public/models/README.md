# Bundled models

## `face_landmarker.task`

The face tracker that moves a player's fox on a call (VIDEO CHAT on the computer
desk, `src/faceTracker.ts`). It is loaded only when a player switches their camera
on, from this folder: no outside server is asked for it.

* What: MediaPipe Face Landmarker, float16, version 1 (478 face landmarks, 52
  expression scores and the head's pose), by Google.
* From: <https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task>,
  byte for byte (3,758,596 bytes, SHA-256
  `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`).
* License: Apache License 2.0, as Google's model card for the Face Landmarker
  states (<https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker>).
  The runtime that reads it, `@mediapipe/tasks-vision`, comes from npm under
  Apache-2.0 too.

The WTFPL of the rest of the game does not replace this license.
