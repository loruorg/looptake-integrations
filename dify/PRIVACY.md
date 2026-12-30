# Privacy

The plugin sends your requests to the Looptake server that you set in **API URL**: your own server, or
Looptake Cloud at https://looptake.com. It also downloads the finished files from the addresses that this
server gives. It contacts no other service.

## What is sent

- your Looptake API key, as the credential of each request to the server
- the parameters of the tool that runs: prompts, texts to speak, ideas, titles, image and video URLs, app inputs
  and settings

The server runs the job on the model providers that you set up there. On Looptake Cloud, Looptake chooses the
provider. When you give a URL, the server or the model provider downloads the file from it.

The key check when you save the credentials reads the name and the usage of your Looptake team. The plugin does
not show or store them.

## What is stored

The plugin itself stores and logs nothing. Dify stores the key encrypted, with the other credentials of your
workspace. The results and a copy of each finished file up to 30 MB are part of your Dify app.

Your Looptake stores the jobs and their files in its library. For Looptake Cloud, see the
[Looptake privacy policy](https://looptake.com/privacy).

The plugin collects no other user data and has no telemetry.

Questions: contact@looptake.com
