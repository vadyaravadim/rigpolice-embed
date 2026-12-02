<?php

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$tool = isset( $attributes['tool'] ) ? trim( (string) $attributes['tool'] ) : '';
if ( '' === $tool ) {
	return '';
}

$from  = isset( $attributes['from'] ) ? trim( (string) $attributes['from'] ) : '';
$to    = isset( $attributes['to'] ) ? trim( (string) $attributes['to'] ) : '';
$width = ( isset( $attributes['width'] ) && is_numeric( $attributes['width'] ) ) ? (int) $attributes['width'] : 0;

$mode_kind = isset( $attributes['modekind'] ) ? trim( (string) $attributes['modekind'] ) : '';
$mode      = isset( $attributes['mode'] ) ? trim( (string) $attributes['mode'] ) : '';
$mode_link = isset( $attributes['modelink'] ) ? trim( (string) $attributes['modelink'] ) : '';

$reserved_kinds = array( 'from', 'to', 'width', 'link', 'nocredit', 'nofollow' );

$script_attributes = array(
	'src'   => 'https://rigpolice.com/embed/' . rawurlencode( $tool ) . '.js',
	'async' => true,
);

if ( '' !== $from && '' !== $to && $from !== $to ) {
	$script_attributes['data-from'] = $from;
	$script_attributes['data-to']   = $to;
}

if ( $width > 0 ) {
	$script_attributes['data-width'] = (string) $width;
}

if ( '' !== $mode && 1 === preg_match( '/^[a-z]+$/', $mode_kind ) && ! in_array( $mode_kind, $reserved_kinds, true ) ) {
	$script_attributes[ 'data-' . $mode_kind ] = $mode;

	if ( 0 === strpos( $mode_link, '/' ) ) {
		$script_attributes['data-link'] = $mode_link;
	}
}

if ( empty( $attributes['showcredit'] ) ) {
	$script_attributes['data-nocredit'] = true;
}

// phpcs:disable WordPress.Security.EscapeOutput.OutputNotEscaped -- get_block_wrapper_attributes() + wp_get_script_tag() return WP-escaped output.
printf(
	'<div %1$s>%2$s</div>',
	get_block_wrapper_attributes(),
	wp_get_script_tag( $script_attributes )
);
// phpcs:enable WordPress.Security.EscapeOutput.OutputNotEscaped
