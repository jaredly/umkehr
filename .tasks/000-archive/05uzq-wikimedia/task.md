examples/react-crdt: instead of the handful of nasa images, I want to use these wikimedia commons images (see stockImages.ts) for the jigsaw puzzle presets.

- choosing a preset image should open a modal showing all the thumnails
- on board creation, we fetch the full-sized (or appropriately sized) image

There should be a build step where we go through the file names and use the wikimedia api to find
1. the thumbnail url
2. the 'full size' url that makes the most sense (i.e. if the full size is 4k, go down 1 or 2 sizes)
