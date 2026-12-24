examples/app-jigsaw-creator: let's add a config for 'tab offset'. this will add some visual interest.
0 means tabs are rendered in the middle, as currently.
1 means tabs are moved rand(0, max that it can move without intersecting another tab)
Tab movement needs to be sequential, because moving one tab means that a neighbor tab might be able to move more or less than previously.
