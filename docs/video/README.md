# Launch video

`landmines.mp4`, 29.6 s, 1920 × 1080 at 60 fps. Directed with the
[Cinetic Studio](https://github.com/Leonxlnx/cinetic) skill and drawn in code.
`landmines.gif` is the silent version shown in the main README.

## Rebuild

`film.py` draws the picture and holds the shared timing. `audio.py` adds the
score and effects. You need FFmpeg, plus Cipher and Interface Sounds from the
links below, which are not checked in.

```sh
pip install numpy scipy skia-python uharfbuzz
python film.py stills sheet.png 60 170 330 590
python film.py render picture.mp4
python audio.py picture.mp4 Cipher.mp3 kenney_interfaceSounds/ landmines.mp4
ffmpeg -i landmines.mp4 -vf "fps=15,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" landmines.gif
```

## Credits

Include the music credit wherever the video is posted.

- "Cipher" Kevin MacLeod ([incompetech.com](https://incompetech.com)). Licensed
  under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
  Excerpts edited to picture, faded and mixed with sound effects.
- [Interface Sounds](https://kenney.nl/assets/interface-sounds) by Kenney, CC0.
  The explosion and whooshes are synthesised in `audio.py`.
- Inter and JetBrains Mono, SIL Open Font License, in `fonts/`.

The code on screen is a demo. The test before the fixes passes in Vitest while
`landmines check` reports the five errors shown. After them it passes with none.
