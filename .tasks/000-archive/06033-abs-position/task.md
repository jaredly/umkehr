examples/block-rich-text: abs positioned blocks should have a default white background color (even if no background is set), and a subtle box shadow.
Also, the dropdown menu needs to be rendered as a portal outside of the positioning parent (so it doesn't get clipped, I think there's a DOM popover api we can use), and z-index higher than any other blocks.
