# YT Sidekick by Ynot?

Three independent Manifest V3 extensions for Microsoft Edge.

| Extension | Use |
| --- | --- |
| [Frames](products/frames/extension) | Save PNG frames and WebM clips from the current YouTube video. |
| [Music](products/music) | Find music credits and save matching tracks to connected services. |
| [Video](products/video) | Download video and audio through a separate Windows helper. |

## Install

Open `edge://extensions`, enable Developer mode, select **Load unpacked** and choose the extension directory for the product you want. Reload YouTube.

Frames needs only the browser. Music and Video also need their own Windows native host. Their host and installer sources are included. Runtime bundles and Spotify account configuration are outside this repository.

## Frames

- Click the camera or press **Shift+S** to save a PNG.
- Right-click or Shift-click the camera and choose 4, 8, 15 or 30 seconds to save a PNG and a clip starting at the current time.
- For a custom clip, choose **Set start marker**, move to the end and choose **Set end marker and save**. The first marker sets the PNG frame. Clips can run up to 60 seconds.

The player replays the selection while recording. Keep the tab open and let Edge save both files. Recording depends on the stream exposed by the player.
