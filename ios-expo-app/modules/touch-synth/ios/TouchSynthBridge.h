#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>

NS_ASSUME_NONNULL_BEGIN

@interface SaiTouchSynthBridge : NSObject

+ (void)performTapX:(double)x
                  y:(double)y
           duration:(double)duration
     verboseLogging:(BOOL)verboseLogging
    deliveryOptions:(NSUInteger)deliveryOptions
         completion:(void (^)(BOOL finished))completion
  NS_SWIFT_NAME(performTap(x:y:duration:verboseLogging:deliveryOptions:completion:));

+ (NSDictionary<NSString *, NSNumber *> *)runtimeDiagnostics
  NS_SWIFT_NAME(runtimeDiagnostics());

@end

NS_ASSUME_NONNULL_END
