# What Root's units come to when the agent asks the service manager for them (`program.rs`): an install tells a component
# of the images of the release it was handed, and the component takes what it was told of as it starts. Root's folders
# stand beside the agent's here.
home=${0%/*}
component=${3#*@}
component=${component%.service}
told=$home/told/$component.env
runs=$home/stacks/$component.env
case "$2 $3" in
  'start uwu-install@'*)
    images=$(sed -n "s/^$component \([^ ]*\) /IMAGE_\U\1\E=/p" "$home/handed/artifact")
    if [ -n "$images" ]; then echo "$images" > "$told"; else rm -f "$told" "$runs"; fi
    ;;
  'restart uwu-component@'* | 'reload-or-restart uwu-component@'*)
    [ ! -e "$told" ] || mv "$told" "$runs"
    ;;
esac
