# Looptake for Open WebUI

A tool for [Open WebUI](https://openwebui.com). The model in your chat makes images, clips, speech and whole videos with [Looptake](https://looptake.com), the open-source AI video studio with every Higgsfield feature, and you watch them in the chat.

![A chat in Open WebUI: the user asks for a clip that starts on a picture, and the clip plays in the chat](https://raw.githubusercontent.com/loruorg/looptake-integrations/main/open-webui/assets/chat.png)

## Install

1. In Open WebUI, open **Workspace > Tools > New Tool** and paste [`looptake.py`](looptake.py), or give **Import** its URL.
2. Open the valves of the tool. Enter a Looptake API key from **Settings > Developers**, with `generations:read` and `generations:write`. For your own server, set `api_url` to its address and `/api/v1`, such as `https://studio.example.com/api/v1`.
3. In a chat, turn the tool on under the plus sign. Ask, for example: "Make a 5 second clip of a corgi in a yellow raincoat."

You need a Looptake: [your own server](https://looptake.com/developers/docs/self-host), free and with no limits, or any plan of [Looptake Cloud](https://looptake.com/pricing), also Free. Tested with Open WebUI 0.14.

## What the model can do

| Function | What it does |
| --- | --- |
| `generate_image` | One to four images from a text, also with reference pictures |
| `generate_video` | A clip from a text, also from a first frame, such as an image from the same chat |
| `generate_speech` | A recording of a text |
| `make_production` | Starts a whole video: script, cast, storyboard, shots, sound, edit and render |
| `check_production` | Reads a production, and shows its video when it is ready |

## Settings

| Valve | Use |
| --- | --- |
| `api_url`, `api_key` | Your Looptake and its key |
| `image_model`, `video_model`, `speech_model` | A model ID of your Looptake. Empty takes the default |
| `draft` | The lowest and cheapest quality, to try things |
| `max_wait_minutes` | How long the chat waits for one result |

A user can enter their own key in **Controls > Valves**. It replaces the key of the admin for that user.

The tool needs `httpx`, which Open WebUI has. It does not run in the [Tool Sandbox](https://docs.openwebui.com/features/tools/#tool-sandbox), where that package is missing. It sends requests to your Looptake only.
