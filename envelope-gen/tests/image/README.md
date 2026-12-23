# Precedent test photos

Photos for the shape-based precedent pipeline (spec v2 §1). Each is cropped to the most frontal part of the facade
and scaled to at most 800 px. The acceptance check (`tests/e2e/precedent-photos.spec.ts`) rebuilds every photo and
measures the rebuilt front view against the photo's own segmentation: solid/void IoU ≥ 0.85 and median colour
distance ΔE ≤ 10 for at least 8 of the photos.

| File                             | Source                                                              | Licence                         |
| -------------------------------- | ------------------------------------------------------------------- | ------------------------------- |
| user-terracotta.jpg              | Supplied by the project owner (23 Dec 2026)                         | Owner's photo, for testing only |
| cc0-dusseldorf-colour-panels.jpg | rawpixel, "Modern office building facade Düsseldorf", via Openverse | CC0 1.0                         |
| cc0-tower-bands.jpg              | rawpixel, "Modern office building facade", via Openverse            | CC0 1.0                         |
| cc0-white-grid.jpg               | rawpixel, "Modern office building facade", via Openverse            | CC0 1.0                         |
| cc0-rowhouses.jpg                | Flickr 5071371511, "Rowhouses, Edmondson Avenue Historic District"  | CC0 1.0                         |
| cc0-cast-iron-front.jpg          | Flickr 5321765179, "Cast-iron front commercial buildings"           | CC0 1.0                         |
| cc0-amsterdam-brick.jpg          | Flickr 12220074995, "2014.01 - Amsterdam photo, Old house-fronts"   | CC0 1.0                         |
| cc0-glass-curtain.jpg            | Flickr 11358872794, "View on the facade of the ARCAM building"      | CC0 1.0                         |
| cc0-office-trees.jpg             | Flickr 10193689836, "Urban trees along an office building facade"   | CC0 1.0                         |

Licences were read from the Openverse API (`license=cc0`) on 23 Dec 2026.
