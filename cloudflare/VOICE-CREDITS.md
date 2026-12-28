# Vexon voice

The optional browser speech feature uses the community Piper JARVIS model by Jack Kawell.
The model card lists MIT and describes the model as an emulation of the movie voice.
It is English-trained and is not an official Marvel or ElevenLabs voice.
https://huggingface.co/jgkawell/jarvis

Browser runtime: @mintplex-labs/piper-tts-web (MIT), ONNX Runtime Web (MIT).
https://github.com/Mintplex-Labs/piper-tts-web
https://github.com/microsoft/onnxruntime

The model and runtime data are streamed through Vexon on first use. Check applicable voice and
training-data rights for your intended use. The browser voice is used if Piper
cannot load or if a browser voice is explicitly selected.
