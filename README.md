# HGhub-Plugin

HGhub plugin collection (HPP 1.0, single-file sources).

Download the HGhub client: <https://github.com/Minireel/HGhub/releases>

| Plugin | Capabilities | Notes |
| --- | --- | --- |
| `bfzy.source` Baofeng Resources | Home / Categories / Search / Details / Playback | |
| `tangxin.vlog` Tangxin Vlog | Home / Actors and tags / Search / Details / Playback | Adult content, enable it in Settings |
| `av321.source` 321AV | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `hanime16.source` H-Anime hanime16 | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `juzong.source` Juzong Cinema | Home / Categories / Search / Details / Playback | |
| `hlws.source` 51 Heiliao | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `chengguo.source` Chengguo Short Drama | Home / Channels / Search / Details / Playback | Adult content, enable it in Settings |
| `jisu.source` Jisu Drama | Home / Categories / Search / Details / Playback | |
| `kxyy.source` Kaixin Cinema | Home / Categories / Search / Details / Playback | Turn off your VPN or proxy |
| `dhvideo.source` Douhua Movies | Home / Categories / Search / Details / Playback | The first episode may wait for a 3 MB play page; later ones use the cache |
| `auete.source` Auete Video | Home / Categories / Details / Playback | Site search needs an image captcha, so search is not offered |
| `netflixgc.source` Netflix Factory | Home / Categories / Search / Details / Playback | |
| `cg91.source` 91 Chigua | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `av591.source` 591AV | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `huangguo.source` Huangguo Short Drama | Home / Categories / Rankings / Search / Details / Playback / Posts | Adult content, enable it in Settings |
| `dbku.source` Duboku | Home / Categories / Filters / Search / Details / Playback | |
| `yingxi.source` Yingxi Video | Home / Categories / Filters / Search / Details / Playback | |
| `hhkan.source` Haohaokan | Home / Categories / Search / Details / Playback | |
| `pianku.source` Pianku | Home / Categories / Search / Details / Playback | |
| `dpw.source` 66 Blockbusters | Home / Categories / Details / Playback | Turn off your VPN or proxy |
| `lovebox.source` 18PORNY | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `heiliao.source` Heiliao | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `hl365.source` Heiliao Never Closes | Home / Categories / Search / Details / Playback | Adult content, enable it in Settings |
| `duanju55.source` 55 Short Dramas | Home / Categories / Search / Details / Playback | |
| `mfdmgw.source` Free Anime | Home / Categories / Search / Details / Playback | |
| `kkphim.source` KKPhim | Home / Categories / Search / Details / Playback | |
| `nguonc.source` NguonC | Home / Categories / Search / Details / Playback | The API only offers a player that must be embedded in the site, so playback opens the title page on phim.nguonc.com in the system browser |
| `vsmov.source` VSMov | Home / Categories / Search / Details / Playback | |

```
manifest/manifest.json      Plugin list, the subscription entry
plugins/bfzy.source.js      Single-file plugin
plugins/tangxin.vlog.js     Single-file plugin
plugins/av321.source.js     Single-file plugin
plugins/hanime16.source.js  Single-file plugin
plugins/juzong.source.js    Single-file plugin
plugins/hlws.source.js      Single-file plugin
plugins/chengguo.source.js  Single-file plugin
plugins/jisu.source.js      Single-file plugin
plugins/kxyy.source.js      Single-file plugin
plugins/dhvideo.source.js   Single-file plugin
plugins/auete.source.js     Single-file plugin
plugins/netflixgc.source.js Single-file plugin
plugins/cg91.source.js      Single-file plugin
plugins/av591.source.js     Single-file plugin
plugins/huangguo.source.js  Single-file plugin
plugins/dbku.source.js      Single-file plugin
plugins/yingxi.source.js    Single-file plugin
plugins/hhkan.source.js     Single-file plugin
plugins/pianku.source.js    Single-file plugin
plugins/dpw.source.js       Single-file plugin
plugins/lovebox.source.js   Single-file plugin
plugins/heiliao.source.js   Single-file plugin
plugins/hl365.source.js     Single-file plugin
plugins/duanju55.source.js  Single-file plugin
plugins/mfdmgw.source.js    Single-file plugin
plugins/kkphim.source.js    Single-file plugin
plugins/nguonc.source.js    Single-file plugin
plugins/vsmov.source.js     Single-file plugin
```

## Subscribe

Import the address below in HGhub. It is a plugin list:

```
https://raw.githubusercontent.com/poisonhs/HGhub-Plugin/main/manifest/manifest.json
```

1. Open HGhub and go to **Plugin Center → Import and Subscribe** (on mobile, open the Plugin Center from "Me").
2. Choose "URL / Subscription", paste the address above and confirm.
3. When the **plugins** appear in the list, select the ones to import. Go back to the home page once their status shows "Ready".

Type in the search box. If results appear, a title opens to its episode list and an episode plays, everything works.

After import the address is saved as a subscription. To pull new versions later, tap "Check for updates" on the subscription page; there is no need to paste it again.

## Notes

- No account is needed. Plugins read and write nothing outside the library, and run only when called.
- `tangxin.vlog`, `av321.source`, `av591.source`, `cg91.source`, `hanime16.source`, `heiliao.source`, `hl365.source`, `lovebox.source`, `hlws.source`, `huangguo.source` and `chengguo.source` declare `meta.mature`. The host hides them by default; they appear only after adult content is allowed in Settings.
- Data and playback addresses come from upstream aggregation APIs. A domain change or API change on a site breaks its plugin; to switch addresses, edit the `API` constant at the top of `plugins/bfzy.source.js`.
- Stream addresses expire. When one expires during playback, the host calls the plugin again with `reason: "refresh"` to resolve a new one.
