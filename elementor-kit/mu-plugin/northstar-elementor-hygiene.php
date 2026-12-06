<?php
/**
 * Plugin Name: Northstar Elementor Hygiene & CWV MU-Plugin
 * Description: Reference staging MU-plugin demonstrating rescued-page scoped Elementor addon dequeue, hero LCP preload + image attribute filters, and frontend-only WP head cleanup.
 * Version: 1.1.0
 * Requires PHP: 8.1
 * Author: Alexander Colombo
 *
 * Reference engineering specimen for Northstar Dental Studio (fictional clinic).
 */

declare(strict_types=1);

namespace Northstar\ElementorHygiene;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class HygieneController {

	private const RESCUED_META_KEY = '_northstar_flexbox_rescued';
	private const HERO_IMAGE_META  = '_northstar_hero_attachment_id';

	/**
	 * Confirmed unused legacy third-party Elementor addon stylesheet handles.
	 * Shared WordPress and Elementor core handles (such as swiper or wp-block-library) are never dequeued.
	 *
	 * @var list<string>
	 */
	private const LEGACY_ADDON_STYLES = array(
		'eael-general',
		'eael-dual-color-header',
		'uael-frontend',
		'jet-elements',
		'jet-elements-skin',
		'happy-elementor-addons',
	);

	/**
	 * Confirmed unused legacy third-party Elementor addon script handles.
	 *
	 * @var list<string>
	 */
	private const LEGACY_ADDON_SCRIPTS = array(
		'eael-general',
		'uael-frontend-script',
		'jet-elements',
		'happy-elementor-addons',
	);

	public static function boot(): void {
		add_action( 'wp_enqueue_scripts', array( self::class, 'dequeue_unused_assets' ), 100 );
		add_action( 'wp_head', array( self::class, 'print_hero_lcp_preload' ), 2 );
		add_action( 'wp', array( self::class, 'strip_wp_head_overhead' ) );

		add_filter( 'wp_get_attachment_image_attributes', array( self::class, 'filter_hero_image_attributes' ), 20, 3 );
		add_filter( 'elementor/frontend/print_google_fonts', array( self::class, 'maybe_disable_elementor_google_fonts' ) );
		add_filter( 'elementor_pro/custom_fonts/font_display', array( self::class, 'force_font_display_swap' ) );
	}

	/**
	 * Explicit opt-in gate: run optimizations only on frontend pages marked as Flexbox-rescued.
	 */
	public static function is_rescued_page(): bool {
		if ( is_admin() || self::is_elementor_editor_or_preview() || ! is_singular() ) {
			return false;
		}

		$post_id = get_queried_object_id();
		if ( $post_id <= 0 ) {
			return false;
		}

		return '1' === (string) get_post_meta( $post_id, self::RESCUED_META_KEY, true );
	}

	/**
	 * Conditionally dequeue confirmed unused third-party addon CSS/JS at priority 100 on rescued pages.
	 * Returns early before both dequeue loops if the template requires forms or sliders.
	 */
	public static function dequeue_unused_assets(): void {
		if ( ! self::is_rescued_page() ) {
			return;
		}

		$post_id = get_queried_object_id();
		if ( self::template_requires_form( $post_id ) || self::template_requires_slider( $post_id ) ) {
			return;
		}

		foreach ( self::LEGACY_ADDON_STYLES as $style_handle ) {
			wp_dequeue_style( $style_handle );
			wp_deregister_style( $style_handle );
		}

		foreach ( self::LEGACY_ADDON_SCRIPTS as $script_handle ) {
			wp_dequeue_script( $script_handle );
			wp_deregister_script( $script_handle );
		}
	}

	/**
	 * Ensure the rendered hero <img> on a rescued page loads eagerly with high fetch priority.
	 *
	 * @param array<string, string> $attr
	 * @param \WP_Post              $attachment
	 * @param string|int[]          $size
	 * @return array<string, string>
	 */
	public static function filter_hero_image_attributes( array $attr, \WP_Post $attachment, string|array $size ): array {
		if ( ! self::is_rescued_page() ) {
			return $attr;
		}

		$hero_id = self::resolve_hero_attachment_id( get_queried_object_id() );
		if ( $hero_id <= 0 || (int) $attachment->ID !== $hero_id ) {
			return $attr;
		}

		$attr['loading']       = 'eager';
		$attr['fetchpriority'] = 'high';
		$attr['decoding']      = 'async';

		return $attr;
	}

	/**
	 * Emit an accurate high-priority LCP preload link on rescued pages.
	 * Pairs imagesrcset and imagesizes only when attachment srcset exists; otherwise emits a clean single-URL preload.
	 */
	public static function print_hero_lcp_preload(): void {
		if ( ! self::is_rescued_page() ) {
			return;
		}

		$post_id = get_queried_object_id();
		$hero_id = self::resolve_hero_attachment_id( $post_id );

		$hero_url = $hero_id > 0 ? wp_get_attachment_image_url( $hero_id, 'full' ) : '';
		if ( ! is_string( $hero_url ) || '' === trim( $hero_url ) ) {
			$hero_url = apply_filters(
				'northstar_hero_lcp_image_url',
				get_theme_file_uri( 'assets/northstar-dental-studio.jpg' )
			);
		}

		if ( ! is_string( $hero_url ) || '' === trim( $hero_url ) ) {
			return;
		}

		$srcset = $hero_id > 0 ? wp_get_attachment_image_srcset( $hero_id, 'full' ) : false;
		if ( is_string( $srcset ) && '' !== trim( $srcset ) ) {
			$sizes = wp_get_attachment_image_sizes( $hero_id, 'full' );
			if ( ! is_string( $sizes ) || '' === trim( $sizes ) ) {
				$sizes = '(max-width: 768px) 100vw, 54vw';
			}

			printf(
				'<link rel="preload" as="image" href="%s" imagesrcset="%s" imagesizes="%s" fetchpriority="high">' . "\n",
				esc_url( $hero_url ),
				esc_attr( $srcset ),
				esc_attr( $sizes )
			);
			return;
		}

		printf(
			'<link rel="preload" as="image" href="%s" fetchpriority="high">' . "\n",
			esc_url( $hero_url )
		);
	}

	/**
	 * Disable Elementor Google Fonts printing strictly on rescued pages that self-host typography.
	 */
	public static function maybe_disable_elementor_google_fonts( bool $print ): bool {
		if ( ! self::is_rescued_page() ) {
			return $print;
		}

		return false;
	}

	/**
	 * Force font-display: swap on custom self-hosted fonts registered in Elementor Pro.
	 */
	public static function force_font_display_swap(): string {
		return 'swap';
	}

	/**
	 * Remove frontend-only WordPress emoji and oEmbed discovery tags on rescued pages.
	 * Hooked on 'wp' so page context is resolved and admin, feeds, and wp_mail remain untouched.
	 */
	public static function strip_wp_head_overhead(): void {
		if ( ! self::is_rescued_page() ) {
			return;
		}

		remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
		remove_action( 'wp_print_styles', 'print_emoji_styles' );
		remove_action( 'wp_head', 'wp_oembed_add_discovery_links' );
		remove_action( 'wp_head', 'wp_oembed_add_host_js' );
		remove_action( 'wp_head', 'wlwmanifest_link' );
		remove_action( 'wp_head', 'rsd_link' );
		remove_action( 'wp_head', 'wp_generator' );
	}

	private static function resolve_hero_attachment_id( int $post_id ): int {
		if ( $post_id <= 0 ) {
			return 0;
		}

		$meta_id = (int) get_post_meta( $post_id, self::HERO_IMAGE_META, true );
		if ( $meta_id <= 0 ) {
			$meta_id = (int) get_post_thumbnail_id( $post_id );
		}

		return (int) apply_filters( 'northstar_hero_lcp_attachment_id', $meta_id, $post_id );
	}

	private static function is_elementor_editor_or_preview(): bool {
		if ( isset( $_GET['elementor-preview'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			return true;
		}

		if ( class_exists( '\Elementor\Plugin' ) ) {
			$instance = \Elementor\Plugin::$instance;
			if ( isset( $instance->editor ) && $instance->editor->is_edit_mode() ) {
				return true;
			}
			if ( isset( $instance->preview ) && $instance->preview->is_preview_mode() ) {
				return true;
			}
		}

		return false;
	}

	private static function template_requires_form( int $post_id ): bool {
		if ( $post_id <= 0 ) {
			return false;
		}

		if ( is_page( array( 'book', 'contact', 'new-patient-intake' ) ) ) {
			return true;
		}

		$content = (string) get_post_field( 'post_content', $post_id );
		return str_contains( $content, 'elementor-form' );
	}

	private static function template_requires_slider( int $post_id ): bool {
		if ( $post_id <= 0 ) {
			return false;
		}

		return '1' === (string) get_post_meta( $post_id, '_northstar_needs_slider', true );
	}
}

HygieneController::boot();
